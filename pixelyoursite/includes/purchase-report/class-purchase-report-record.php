<?php
/**
 * What an order keeps about its profit tracking, for the order box.
 *
 * @package PixelYourSite
 */

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

/**
 * The profit facts of a WooCommerce order, written when its Purchase is
 * handled and read on the order page.
 *
 * Reporting only: nothing here decides what is sent, and a failure to write
 * never stops an event.
 *
 * The free plugin keeps them under a key of its own. PixelYourSite Pro reads
 * its delivery record, which also says whether Meta took the Purchase; this
 * record cannot say that, so Pro must not take it for its own. The two parts
 * have the shape Pro gives them:
 *
 * - 'setup':       the profit settings when the Purchase was first handled:
 *                  'time', 'poas' (always false here), 'net_revenue' (the
 *                  switch), 'meta_api' (on, no_token, off, none), 'profit_apis'
 *                  (always empty here), 'cog' => 'source', 'pixel', 'wc'.
 * - 'net_revenue': what happened to Meta's net_revenue: 'state' (added,
 *                  skipped), 'reason' (no_cost, no_source, not_positive,
 *                  whole_order), 'value', 'missing', 'missing_count', 'time'.
 */
class PurchaseReportRecord {

	/**
	 * PixelYourSite Pro reads this key and the record's shape for orders placed
	 * while this plugin was active (its PurchaseReportExtras::FREE_RECORD_META_KEY).
	 * Do not rename the key or change the shape without changing Pro too.
	 */
	const META_KEY = '_pys_purchase_profit';

	/** Set by the thank-you page when it builds the Purchase. */
	const PAGE_FLAG = '_pys_purchase_event_fired';

	/** Products without a cost that the record names; the rest are counted. */
	const MISSING_COST_MAX = 5;

	/**
	 * @param mixed $order WC_Order
	 * @return array The record, empty when the order has none
	 */
	public static function read( $order ) {
		if ( ! is_object( $order ) || ! method_exists( $order, 'get_meta' ) ) {
			return array();
		}
		$record = $order->get_meta( self::META_KEY, true );

		return is_array( $record ) ? $record : array();
	}

	/**
	 * Put the profit settings of the day on an order whose Purchase the
	 * thank-you page builds for the first time. The caller saves the order.
	 *
	 * An order whose Purchase was built before stays without them: today's
	 * settings say nothing about the day it was placed.
	 *
	 * @param mixed $order WC_Order
	 * @return void
	 */
	public static function addSetup( $order ) {
		try {
			if ( ! is_object( $order ) || ! method_exists( $order, 'update_meta_data' ) || $order->get_meta( self::PAGE_FLAG, true ) ) {
				return;
			}
			$record = self::read( $order );
			if ( ! empty( $record['setup'] ) ) {
				return;
			}
			$record['setup'] = self::setupSnapshot();
			$order->update_meta_data( self::META_KEY, $record );
		} catch ( \Throwable $e ) {
			PYS()->getLog()->debug( 'Profit settings not noted: ' . $e->getMessage() );
		}
	}

	/**
	 * Note whether net_revenue went into the order's Meta API Purchase, and
	 * why not.
	 *
	 * The same fact again changes nothing, and what was added stays added when
	 * a later build of the event decides otherwise.
	 *
	 * @param mixed      $order WC_Order
	 * @param array|null $value 'state' (added, skipped) and 'reason'; null works
	 *                          the reason out from the Cost of Goods check.
	 * @return void
	 */
	public static function noteNetRevenue( $order, $value ) {
		try {
			if ( ! ( $order instanceof \WC_Order ) ) {
				return;
			}
			if ( null === $value ) {
				$check = pys_cog_order_cost_check( $order );
				if ( ! $check['available'] ) {
					$value = array(
						'state'  => 'skipped',
						'reason' => 'no_source',
					);
				} elseif ( ! empty( $check['missing'] ) ) {
					$value = array(
						'state'  => 'skipped',
						'reason' => 'no_cost',
					) + pys_cog_missing_for_record( $check );
				} else {
					$value = array(
						'state'  => 'skipped',
						'reason' => 'not_positive',
					);
				}
			}
			if ( empty( $value['state'] ) ) {
				return;
			}

			// Its own copy of the order: the caller's may hold changes that are not this method's to save.
			$fresh = wc_get_order( (int) $order->get_id() );
			if ( ! $fresh ) {
				return;
			}

			$stored   = self::read( $fresh );
			$record   = $stored;
			$previous = isset( $record['net_revenue'] ) && is_array( $record['net_revenue'] ) ? $record['net_revenue'] : array();
			$compare  = $previous;
			unset( $compare['time'] );
			$stays = isset( $previous['state'] ) && 'added' === $previous['state'] && 'added' !== $value['state'];
			if ( ! $stays && $compare !== $value ) {
				$value['time']         = time();
				$record['net_revenue'] = $value;
			}

			// A Purchase handled without the thank-you page (the order-status path) starts the record here.
			if ( empty( $record['setup'] ) && ! $fresh->get_meta( self::PAGE_FLAG, true ) ) {
				$record['setup'] = self::setupSnapshot();
			}

			if ( $record !== $stored ) {
				$fresh->update_meta_data( self::META_KEY, $record );
				$fresh->save_meta_data();
			}
		} catch ( \Throwable $e ) {
			PYS()->getLog()->debug( 'Meta net_revenue: outcome not noted: ' . $e->getMessage() );
		}
	}

	/**
	 * The net_revenue switch, the Meta Conversion API and the Cost of Goods
	 * sources as they are now. Settings only: no product is read.
	 *
	 * @return array{time: int, poas: bool, net_revenue: bool, meta_api: string, profit_apis: string[], cog: array{source: string, pixel: bool, wc: bool}}
	 */
	public static function setupSnapshot() {
		$meta_api = 'none';
		if ( Facebook()->configured() ) {
			if ( ! Facebook()->getOption( 'use_server_api' ) ) {
				$meta_api = 'off';
			} elseif ( 0 === count( array_filter( (array) Facebook()->getApiToken() ) ) ) {
				$meta_api = 'no_token';
			} else {
				$meta_api = 'on';
			}
		}

		return array(
			'time'        => time(),
			'poas'        => false,
			'net_revenue' => (bool) PYS()->getOption( 'woo_meta_net_revenue_enabled' ),
			'meta_api'    => $meta_api,
			'profit_apis' => array(),
			'cog'         => array(
				'source' => (string) pys_cog_get_source(),
				'pixel'  => (bool) isPixelCogActive(),
				'wc'     => (bool) pys_cog_wc_is_ready(),
			),
		);
	}
}
