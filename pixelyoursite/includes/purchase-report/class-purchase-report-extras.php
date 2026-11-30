<?php
/**
 * The Profit section of the order box.
 *
 * @package PixelYourSite
 */

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

/**
 * What the order's record says about Meta's net_revenue, in the words the
 * order box shows. The ProfitConversion event is named as a Pro feature.
 *
 * Everything about a past order comes from the record, written when its
 * Purchase was handled. Today's settings are read for one thing only: to say
 * that a step that was missing then is in place now.
 */
class PurchaseReportExtras {

	const COG_PLUGIN_URL = 'https://www.pixelyoursite.com/plugins/woocommerce-cost-of-goods';

	const PRO_URL = 'https://www.pixelyoursite.com/?utm_source=pys-free-plugin&utm_medium=order-box&utm_campaign=profit-conversion';

	/** Products without a cost that are named; the rest are counted. */
	const NAMED_PRODUCTS = 2;

	/** Tags a step's text may carry. */
	const LINK_TAGS = array(
		'a' => array(
			'href'   => array(),
			'target' => array(),
			'rel'    => array(),
		),
	);

	/**
	 * @param string $type     'woo' or 'edd'
	 * @param int    $order_id
	 * @return array{profit: array|null, refunds: null} A section that has nothing to show is null
	 */
	public static function forOrder( $type, $order_id ) {
		$empty = array(
			'profit'  => null,
			'refunds' => null,
		);

		if ( 'woo' !== $type || ! function_exists( 'wc_get_order' ) ) {
			return $empty;
		}

		try {
			$order = wc_get_order( (int) $order_id );
			if ( ! $order || ! method_exists( $order, 'get_currency' ) ) {
				return $empty;
			}

			$empty['profit'] = self::profit( PurchaseReportRecord::read( $order ), $order );
		} catch ( \Throwable $e ) {
			$empty['profit'] = null;
		}

		return $empty;
	}

	/**
	 * The Profit section: Meta's net_revenue and, when something was missing,
	 * the three things it needs.
	 *
	 * @param array     $record PurchaseReportRecord::read() value
	 * @param \WC_Order $order
	 * @return array{hint: string, rows: array[], guide: array[]}|null Null for an order from before these facts were recorded, or a site without the Meta pixel
	 */
	public static function profit( array $record, $order ) {
		$setup = isset( $record['setup'] ) && is_array( $record['setup'] ) ? $record['setup'] : null;
		if ( null === $setup ) {
			return null;
		}

		$setup += array(
			'net_revenue' => false,
			'meta_api'    => 'none',
			'cog'         => array(),
		);
		$setup['cog'] = ( is_array( $setup['cog'] ) ? $setup['cog'] : array() ) + array(
			'source' => 'auto',
			'pixel'  => false,
			'wc'     => false,
		);

		// net_revenue is Meta's alone: without the Meta pixel there is nothing to say.
		if ( 'none' === $setup['meta_api'] ) {
			return null;
		}

		$currency = (string) $order->get_currency();
		$money    = function ( $amount ) use ( $currency ) {
			return PurchaseReportAdmin::money( 'woo', (float) $amount, $currency );
		};

		$row   = self::netRevenueRow( $record, $setup, $money );
		$guide = self::guide( $record, $setup, $order );

		$missing = 0;
		foreach ( $guide as $step ) {
			if ( $step['missing'] && ! $step['fixed'] ) {
				++$missing;
			}
		}

		if ( 'sent' === $row['state'] ) {
			/* translators: %s: amount */
			$hint = sprintf( __( 'sent · %s', 'pys' ), $money( $row['value'] ) );
		} elseif ( $missing > 0 ) {
			/* translators: %d: number of steps */
			$hint = sprintf( _n( 'not sent · %d step missing', 'not sent · %d steps missing', $missing, 'pys' ), $missing );
		} else {
			$hint = __( 'not sent', 'pys' );
		}

		$rows = array( $row );
		if ( ! PurchaseReportAdmin::isProLineHidden() ) {
			$rows[] = self::profitConversionRow();
		}

		return array(
			'hint'  => $hint,
			'rows'  => $rows,
			'guide' => $guide,
		);
	}

	/**
	 * The ProfitConversion event is PixelYourSite Pro's: the row says so, and
	 * goes away with the other Pro lines when the user hides them.
	 *
	 * @return array See netRevenueRow(), plus 'label_url': where the label links to
	 */
	private static function profitConversionRow() {
		return array(
			'event'     => 'ProfitConversion',
			/* translators: %s: platform names */
			'sent_to'   => sprintf( __( '%s (API)', 'pys' ), 'Meta, GA4, TikTok' ),
			'state'     => 'off',
			'label'     => __( 'Available in PixelYourSite Pro', 'pys' ),
			'label_url' => self::PRO_URL,
			'note'      => __( 'the order\'s profit, sent as an event of its own', 'pys' ),
			'value'     => null,
			'lines'     => array(),
			'link'      => null,
		);
	}

	/**
	 * @param array    $record
	 * @param array    $setup
	 * @param callable $money
	 * @return array{event: string, sent_to: string, state: string, label: string, note: string, value: float|null, lines: array, link: array|null}
	 */
	private static function netRevenueRow( array $record, array $setup, $money ) {
		$row = array(
			'event'   => 'Meta net_revenue',
			'sent_to' => __( 'Meta, with the Purchase API event', 'pys' ),
			'state'   => 'not_sent',
			'label'   => __( 'Not sent', 'pys' ),
			'note'    => '',
			'value'   => null,
			'lines'   => array(),
			'link'    => null,
		);

		$note = isset( $record['net_revenue'] ) && is_array( $record['net_revenue'] ) ? $record['net_revenue'] : null;

		if ( null !== $note && isset( $note['state'] ) && 'added' === $note['state'] ) {
			$row['state'] = 'sent';
			$row['label'] = __( 'Sent', 'pys' );
			$row['value'] = isset( $note['value'] ) ? (float) $note['value'] : 0.0;
			$row['note']  = $money( $row['value'] );

			return $row;
		}

		if ( null !== $note ) {
			$row['note'] = self::skipNote( isset( $note['reason'] ) ? (string) $note['reason'] : '' );

			return $row;
		}

		if ( ! $setup['net_revenue'] ) {
			$row['state'] = 'off';
			$row['label'] = __( 'Off', 'pys' );
			$row['note']  = __( 'the switch was off when this order was placed', 'pys' );
		} elseif ( 'on' === $setup['meta_api'] && ! self::cogAvailable( $setup ) ) {
			$row['note'] = self::skipNote( 'no_source' );
		} else {
			$row['note'] = __( 'the Meta Purchase API event was not sent', 'pys' );
		}

		return $row;
	}

	/**
	 * Why net_revenue was not sent, in the words of the Status column.
	 *
	 * @param string $reason Reason code of the record
	 * @return string
	 */
	private static function skipNote( $reason ) {
		$notes = array(
			'no_cost'      => __( 'a product had no cost', 'pys' ),
			'no_source'    => __( 'Cost of Goods is not set up', 'pys' ),
			'not_positive' => __( 'the profit was zero or negative', 'pys' ),
			'whole_order'  => __( 'the Purchase event did not cover the whole order', 'pys' ),
		);

		return isset( $notes[ $reason ] ) ? $notes[ $reason ] : '';
	}

	/**
	 * Could the selected Cost of Goods source be read?
	 *
	 * @param array $setup Settings of the record, or PurchaseReportRecord::setupSnapshot()
	 * @return bool
	 */
	private static function cogAvailable( array $setup ) {
		$cog  = isset( $setup['cog'] ) && is_array( $setup['cog'] ) ? $setup['cog'] : array();
		$cog += array(
			'source' => 'auto',
			'pixel'  => false,
			'wc'     => false,
		);

		if ( 'pixel_cog' === $cog['source'] ) {
			return (bool) $cog['pixel'];
		}
		if ( 'wc_cog' === $cog['source'] ) {
			return (bool) $cog['wc'];
		}

		return $cog['pixel'] || $cog['wc'];
	}

	/**
	 * The three things Meta's net_revenue needs, each with its state when the
	 * order was placed. Empty when none of them was missing.
	 *
	 * @param array     $record
	 * @param array     $setup
	 * @param \WC_Order $order
	 * @return array[] Steps: title, state (sent, not_sent, off), label, sep (between label and text), text (HTML, links only), link, missing, fixed
	 */
	private static function guide( array $record, array $setup, $order ) {
		$now = null;
		try {
			$now = PurchaseReportRecord::setupSnapshot();
		} catch ( \Throwable $e ) {
			$now = null;
		}

		$steps = array(
			self::costStep( $record, $setup, $order, $now ),
			self::apiStep( $setup, $now ),
			self::switchStep( $setup, $now ),
		);

		foreach ( $steps as $step ) {
			if ( $step['missing'] ) {
				return $steps;
			}
		}

		return array();
	}

	/**
	 * Step 1, Cost of Goods.
	 *
	 * The products without a cost come from the record. An order whose costs
	 * were never checked (the switch was off, or the Meta API was) is checked
	 * now, so the step can say what is left to do.
	 *
	 * @param array      $record
	 * @param array      $setup
	 * @param \WC_Order  $order
	 * @param array|null $now    Settings as they are now
	 * @return array
	 */
	private static function costStep( array $record, array $setup, $order, $now ) {
		$step = array(
			'title'   => __( '1. Cost of Goods', 'pys' ),
			'state'   => 'sent',
			'label'   => __( 'Set for every product', 'pys' ),
			'sep'     => ' ',
			'text'    => '',
			'link'    => null,
			'missing' => false,
			'fixed'   => false,
		);

		$missing  = null;
		$count    = 0;
		$recorded = false;
		$note     = isset( $record['net_revenue'] ) && is_array( $record['net_revenue'] ) ? $record['net_revenue'] : null;
		if ( null !== $note ) {
			$reason = isset( $note['reason'] ) ? (string) $note['reason'] : '';
			if ( 'no_cost' === $reason ) {
				$missing  = isset( $note['missing'] ) && is_array( $note['missing'] ) ? $note['missing'] : array();
				$count    = isset( $note['missing_count'] ) ? (int) $note['missing_count'] : count( $missing );
				$recorded = true;
			} elseif ( in_array( $reason, array( '', 'not_positive' ), true ) ) {
				// Sent, or held back for another reason after the costs were read: every product had one.
				$missing  = array();
				$recorded = true;
			}
		}

		$not_set_up = ! self::cogAvailable( $setup );
		$check_now  = null;
		if ( ! $not_set_up && ( null === $missing || ! empty( $missing ) ) ) {
			try {
				$check_now = pys_cog_order_cost_check( $order );
			} catch ( \Throwable $e ) {
				$check_now = null;
			}
		}

		if ( $not_set_up ) {
			$step['state']   = 'not_sent';
			$step['label']   = __( 'Not set up', 'pys' );
			$step['sep']     = '. ';
			$step['missing'] = true;
			$step['fixed']   = is_array( $now ) && self::cogAvailable( $now );
			$step['text']    = wp_kses(
				sprintf(
					/* translators: %s: link to the PixelYourSite Cost of Goods plugin */
					__( 'Use the %s, or turn on WooCommerce\'s own Cost of Goods under WooCommerce › Settings › Advanced › Features. Then add a cost to your products.', 'pys' ),
					'<a href="' . esc_url( self::COG_PLUGIN_URL ) . '" target="_blank" rel="noopener noreferrer">' . esc_html__( 'PixelYourSite Cost of Goods plugin', 'pys' ) . '</a>'
				),
				self::LINK_TAGS
			);

			return self::withFixed( $step );
		}

		if ( null === $missing && is_array( $check_now ) ) {
			// Never checked at order time: the products as they are now.
			if ( ! $check_now['available'] ) {
				return $step;
			}
			$missing = array_slice( $check_now['missing'], 0, PurchaseReportRecord::MISSING_COST_MAX );
			$count   = count( $check_now['missing'] );
		}

		if ( empty( $missing ) ) {
			return $step;
		}

		$step['state']   = 'not_sent';
		$step['label']   = __( 'Missing', 'pys' );
		$step['missing'] = true;
		$step['fixed']   = $recorded && is_array( $check_now ) && $check_now['available'] && empty( $check_now['missing'] );

		$named  = array_slice( array_values( $missing ), 0, self::NAMED_PRODUCTS );
		$single = 1 === $count && 1 === count( $named );
		$names  = array();
		foreach ( $named as $product ) {
			$name    = '"' . esc_html( isset( $product['name'] ) ? (string) $product['name'] : '' ) . '"';
			$url     = self::productUrl( $product );
			$names[] = ( ! $single && '' !== $url ) ? '<a href="' . esc_url( $url ) . '">' . $name . '</a>' : $name;
		}

		if ( $count > count( $named ) ) {
			$list = sprintf(
				/* translators: 1: product names, 2: number of further products */
				_n( '%1$s and %2$d more', '%1$s and %2$d more', $count - count( $named ), 'pys' ),
				implode( ', ', $names ),
				$count - count( $named )
			);
		} else {
			$list = PurchaseReport::joinList( $names );
		}

		$sources = array(
			'auto'      => __( 'the PixelYourSite Cost of Goods plugin, then WooCommerce', 'pys' ),
			'pixel_cog' => __( 'the PixelYourSite Cost of Goods plugin', 'pys' ),
			'wc_cog'    => __( 'WooCommerce', 'pys' ),
		);
		$source  = isset( $sources[ $setup['cog']['source'] ] ) ? $sources[ $setup['cog']['source'] ] : $sources['auto'];

		$step['text'] = wp_kses(
			/* translators: %s: product names */
			sprintf( __( 'for %s.', 'pys' ), $list )
			/* translators: %s: where the costs were looked for */
			. ' ' . esc_html( sprintf( __( 'Checked: %s.', 'pys' ), $source ) ),
			self::LINK_TAGS
		);

		if ( $single ) {
			$url = self::productUrl( $named[0] );
			if ( '' !== $url ) {
				$step['link'] = array(
					'text' => __( 'Add a cost', 'pys' ),
					'url'  => $url,
				);
			}
		}

		return self::withFixed( $step );
	}

	/**
	 * Step 2, the Meta Conversion API.
	 *
	 * @param array      $setup
	 * @param array|null $now
	 * @return array
	 */
	private static function apiStep( array $setup, $now ) {
		$step = array(
			'title'   => __( '2. Meta Conversion API', 'pys' ),
			'state'   => 'sent',
			'label'   => __( 'On', 'pys' ),
			'sep'     => ' ',
			'text'    => '',
			'link'    => null,
			'missing' => false,
			'fixed'   => false,
		);

		if ( 'on' === $setup['meta_api'] ) {
			return $step;
		}

		$step['state']   = 'not_sent';
		$step['label']   = 'no_token' === $setup['meta_api'] ? __( 'No token', 'pys' ) : __( 'Off', 'pys' );
		$step['sep']     = ': ';
		$step['text']    = esc_html__( 'the Purchase was sent by the pixel only', 'pys' );
		$step['missing'] = true;
		$step['fixed']   = is_array( $now ) && isset( $now['meta_api'] ) && 'on' === $now['meta_api'];
		$step['link']    = array(
			'text' => __( 'Open the Meta settings', 'pys' ),
			'url'  => admin_url( 'admin.php?page=pixelyoursite#pys_facebook_use_server_api' ),
		);

		return self::withFixed( $step );
	}

	/**
	 * Step 3, the net_revenue switch.
	 *
	 * @param array      $setup
	 * @param array|null $now
	 * @return array
	 */
	private static function switchStep( array $setup, $now ) {
		$step = array(
			'title'   => __( '3. Send net_revenue to Meta', 'pys' ),
			'state'   => 'sent',
			'label'   => __( 'On', 'pys' ),
			'sep'     => ' ',
			'text'    => '',
			'link'    => null,
			'missing' => false,
			'fixed'   => false,
		);

		if ( $setup['net_revenue'] ) {
			return $step;
		}

		$step['state']   = 'off';
		$step['label']   = __( 'Off', 'pys' );
		$step['text']    = esc_html__( 'when this order was placed', 'pys' );
		$step['missing'] = true;
		$step['fixed']   = is_array( $now ) && ! empty( $now['net_revenue'] );
		$step['link']    = array(
			'text' => __( 'Turn on net_revenue', 'pys' ),
			'url'  => admin_url( 'admin.php?page=pixelyoursite&tab=woo#pys_core_woo_meta_net_revenue_enabled' ),
		);

		return self::withFixed( $step );
	}

	/**
	 * A step that is in place today says so and needs no link.
	 *
	 * @param array $step
	 * @return array
	 */
	private static function withFixed( array $step ) {
		if ( ! $step['fixed'] ) {
			return $step;
		}

		$fixed        = esc_html__( 'Fixed since: later orders carry it.', 'pys' );
		$step['text'] = '' === $step['text'] ? $fixed : rtrim( $step['text'] ) . ( preg_match( '/[.!?]$/', rtrim( wp_strip_all_tags( $step['text'] ) ) ) ? ' ' : '. ' ) . $fixed;
		$step['link'] = null;

		return $step;
	}

	/**
	 * @param array $product 'id' of the record
	 * @return string Edit link of the product, empty when there is none for this user
	 */
	private static function productUrl( array $product ) {
		$id = isset( $product['id'] ) ? (int) $product['id'] : 0;
		if ( $id <= 0 || ! current_user_can( 'edit_post', $id ) ) {
			return '';
		}
		$url = get_edit_post_link( $id, 'raw' );

		return is_string( $url ) ? $url : '';
	}
}
