<?php

namespace PixelYourSite;

defined( 'ABSPATH' ) || exit;

/**
 * Meta "Sensitive Data" settings (Meta settings page).
 *
 * The option keys keep their historical names: `enabled_medical` is the master
 * switch and `do_not_track_medical_param` the list of parameters removed from
 * Meta Pixel and Conversions API events. `disable_search_pages` and
 * `sensitive_search_patterns` stop all Meta events on search pages.
 * Same logic as PixelYourSite Pro; Free offers the parameters it sends.
 */
class SensitiveData {

	/**
	 * Meta needs these for the event to count, and dynamic ads and catalog
	 * matching need the content ones. They are never offered in the list and
	 * never removed, whatever a stored selection says.
	 */
	const PROTECTED_PARAMS = array( 'value', 'currency', 'num_items', 'content_ids', 'content_type', 'contents' );

	/**
	 * Default selection for new installs and for sites that never used the option.
	 * Only free text a visitor or an editor wrote (titles, names, labels, URLs,
	 * categories, tags, search text, coupon codes).
	 */
	const DEFAULT_SELECTION = array(
		'event_url',
		'landing_page',
		'page_title',
		'post_title',
		'post_category',
		'download_url',
		'download_name',
		'content_name',
		'categories',
		'category_name',
		'tags',
		'content_category',
		'search_string',
		'text',
	);

	/**
	 * The keys the "Medical Content" list offered before this change. A site
	 * that had the option on chose among these on purpose, so the migration
	 * never adds one of them back to its selection.
	 */
	const LEGACY_PARAMS = array( 'event_url', 'landing_page', 'post_id', 'post_title', 'post_type', 'page_title', 'content_name', 'content_type', 'categories', 'category_name', 'tags', 'user_role', 'plugin' );

	/**
	 * Default keys that are new in this version (not in LEGACY_PARAMS).
	 *
	 * @return string[]
	 */
	public static function newDefaultKeys() {
		return array_values( array_diff( self::DEFAULT_SELECTION, self::LEGACY_PARAMS ) );
	}

	/**
	 * Defaults shipped before this change: since 11.2.2.1, and before it
	 * (without category_name). A stored selection equal to one of them was never
	 * edited by the site owner.
	 */
	const LEGACY_DEFAULTS = array(
		array( 'event_url', 'post_title', 'page_title', 'landing_page', 'content_name', 'categories', 'category_name', 'tags' ),
		array( 'event_url', 'post_title', 'page_title', 'landing_page', 'content_name', 'categories', 'tags' ),
	);

	/**
	 * WordPress core search: the `s` query parameter, even when empty.
	 */
	const SEARCH_QUERY_ANY = array( 's' );

	/**
	 * Query parameters used by search plugins and themes for their result
	 * pages. They count only with a value, so a bare `?q=` is not a search.
	 * `keyword` is left out on purpose: ad tracking templates put it on landing
	 * pages ({keyword}), and every ad click would lose its Meta events.
	 */
	const SEARCH_QUERY_PARAMS = array(
		'q',
		'query',
		'search',
		'search_query',
		'search_term',
		'searchterm',
		'fwp_search',  // FacetWP, legacy fwp_ prefix, only when the facet is named search
		'woof_text',   // HUSKY (WOOF) text search
		'_sf_s',       // Search & Filter Pro 2
		'_search',     // WP Grid Builder or FacetWP facet named search (the name is the owner's choice)
		// Fixed names, checked in each plugin's source or documentation:
		'wpf_q',            // WBW Product Filter
		'srch',             // Filter Everything
		'search_keywords',  // WP Job Manager
		'tribe-bar-search', // The Events Calendar
		'bbp_search',       // bbPress with plain permalinks (pretty URLs use the `search` path segment)
		'searchwp',         // SearchWP supplemental engine
		'swpquery',         // SearchWP shortcodes and Live Search widget
		'ep-search',        // ElasticPress Instant Results
	);

	/**
	 * Whole path segments of search result pages (WordPress core `/search/term/`
	 * and common translated slugs). `recherche` and `ricerca` are left out on
	 * purpose: they also mean "research", and a /recherche/ section of a medical
	 * site would lose all its Meta events. An owner can add them as a pattern.
	 */
	const SEARCH_PATH_SEGMENTS = array( 'search', 'search-results', 'suche', 'buscar' );

	/**
	 * Keys read from the URL fragment (`#?s=term`, `#q=term`) by AJAX search
	 * interfaces. The browser is the only one that sees the fragment.
	 */
	const SEARCH_HASH_PARAMS = array( 's', 'q', 'search' );

	/**
	 * Labels of the selectable parameters, in display order (grouped).
	 *
	 * @return array key => label
	 */
	public static function parameterLabels() {
		return array(
			// Page and URL
			'event_url'        => __( 'Event URL', 'pys' ),
			'landing_page'     => __( 'Landing Page URL', 'pys' ),
			'page_title'       => __( 'Page Title', 'pys' ),
			'post_title'       => __( 'Post Title', 'pys' ),
			'post_category'    => __( 'Post Category', 'pys' ),
			'download_url'     => __( 'Download URL', 'pys' ),
			'download_name'    => __( 'Download Name', 'pys' ),
			'post_id'          => __( 'Post ID', 'pys' ),
			'post_type'        => __( 'Post Type', 'pys' ),
			// Content
			'content_name'     => __( 'Content Name', 'pys' ),
			'categories'       => __( 'Categories', 'pys' ),
			'category_name'    => __( 'Category Name', 'pys' ),
			'tags'             => __( 'Tags', 'pys' ),
			'content_category' => __( 'Content Category', 'pys' ),
			'search_string'    => __( 'Search text', 'pys' ),
			// Interaction text
			'text'             => __( 'Button, link or form text', 'pys' ),
			'form_id'          => __( 'Form ID', 'pys' ),
			'form_class'       => __( 'Form Class', 'pys' ),
			// Order
			'order_id'         => __( 'Order ID', 'pys' ),
			'tax'              => __( 'Tax', 'pys' ),
			'fees'             => __( 'Fees', 'pys' ),
			'total'            => __( 'Total', 'pys' ),
			'predicted_ltv'    => __( 'Predicted LTV', 'pys' ),
			// Context
			'user_role'        => __( 'User Role', 'pys' ),
			'plugin'           => __( 'Plugin', 'pys' ),
		);
	}

	/**
	 * Master switch ("Don't track sensitive parameters").
	 */
	public static function isEnabled() {
		return (bool) Facebook()->getOption( 'enabled_medical' );
	}

	/**
	 * The stored selection without empty entries and without protected keys.
	 *
	 * @return string[]
	 */
	public static function selectedParams() {
		return self::cleanSelection( Facebook()->getOption( 'do_not_track_medical_param' ) );
	}

	/**
	 * @param mixed $selection Stored multi-select value (array, or anything else when damaged).
	 * @return string[]
	 */
	public static function cleanSelection( $selection ) {
		$selection = is_array( $selection ) ? $selection : array();
		$clean     = array();

		foreach ( $selection as $key ) {
			if ( ! is_scalar( $key ) ) {
				continue;
			}
			$key = (string) $key;
			if ( '' === $key || in_array( $key, self::PROTECTED_PARAMS, true ) || in_array( $key, $clean, true ) ) {
				continue;
			}
			$clean[] = $key;
		}

		return $clean;
	}

	/**
	 * Remove the selected parameters (Meta only, master switch on).
	 *
	 * @param array $params Event parameters.
	 * @return array
	 */
	public static function filterParams( $params ) {
		if ( ! is_array( $params ) || ! self::isEnabled() ) {
			return $params;
		}

		foreach ( self::selectedParams() as $key ) {
			unset( $params[ $key ] );
		}

		return $params;
	}

	/**
	 * Whether one parameter is removed from Meta events right now (master switch
	 * on and the key selected). For code that sets a Meta field from a different
	 * key than the one the selection names.
	 *
	 * @param string $key
	 * @return bool
	 */
	public static function removes( $key ) {
		return self::isEnabled() && in_array( $key, self::selectedParams(), true );
	}

	/**
	 * @param mixed $selection
	 * @return bool True when the selection equals a shipped default (order ignored).
	 */
	public static function isLegacyDefault( $selection ) {
		$selection = self::cleanSelection( $selection );
		sort( $selection );

		foreach ( self::LEGACY_DEFAULTS as $legacy ) {
			sort( $legacy );
			if ( $legacy === $selection ) {
				return true;
			}
		}

		return false;
	}

	/**
	 * "Don't track search pages": works only with the master switch on.
	 */
	public static function searchBlockingEnabled() {
		return self::isEnabled() && (bool) Facebook()->getOption( 'disable_search_pages' );
	}

	/**
	 * Patterns used on the server and exported to the browser, so both sides
	 * decide the same way.
	 *
	 * @return array
	 */
	public static function searchPatterns() {
		$extra_params = array();
		$extra_paths  = array();

		$lines = preg_split( '/\r\n|\r|\n/', (string) Facebook()->getOption( 'sensitive_search_patterns' ) );
		foreach ( $lines as $line ) {
			$line = trim( $line );
			if ( '' === $line ) {
				continue;
			}
			if ( '/' === $line[0] ) {
				$extra_paths[] = $line;
			} else {
				$extra_params[] = $line;
			}
		}

		$patterns = array(
			'query_any'    => self::SEARCH_QUERY_ANY,
			'query'        => self::SEARCH_QUERY_PARAMS,
			'paths'        => self::SEARCH_PATH_SEGMENTS,
			'hash'         => self::SEARCH_HASH_PARAMS,
			'extra_params' => $extra_params,
			'extra_paths'  => $extra_paths,
		);

		/**
		 * Search page patterns of the "Don't track search pages" option. The same
		 * value is used on the server and in the browser.
		 *
		 * @param array $patterns query_any, query, paths, hash, extra_params, extra_paths.
		 */
		$filtered = apply_filters( 'pys_sensitive_search_patterns', $patterns );

		$result = is_array( $filtered ) ? array_merge( $patterns, $filtered ) : $patterns;

		// The browser needs real lists: a list with gaps in its keys (array_diff(),
		// unset() in a filter) is sent as a JSON object and the whole list is ignored.
		foreach ( array( 'query_any', 'query', 'paths', 'hash', 'extra_params', 'extra_paths' ) as $key ) {
			$result[ $key ] = is_array( $result[ $key ] ) ? array_values( $result[ $key ] ) : array();
		}

		return $result;
	}

	/**
	 * Wildcard pattern (`*` only, plain text otherwise) as a regular expression.
	 *
	 * @param string $pattern
	 * @param bool   $whole Whole value (query parameter names) or the start of it (paths).
	 * @return string
	 */
	private static function wildcardRegex( $pattern, $whole ) {
		$regex = str_replace( '\*', '.*', preg_quote( $pattern, '#' ) );

		return $whole ? '#^' . $regex . '$#iu' : '#^' . $regex . '#iu';
	}

	/**
	 * Lower-case that folds non-ASCII letters too, the way the browser does, so
	 * a Cyrillic or Greek path segment matches whatever its case.
	 *
	 * @param string $text
	 * @return string
	 */
	private static function lower( $text ) {
		return function_exists( 'mb_strtolower' ) ? mb_strtolower( $text, 'UTF-8' ) : strtolower( $text );
	}

	/**
	 * A query string as name/value pairs, the way the browser check reads it
	 * (no PHP renaming of dots or spaces, `name[...]` counts as `name`).
	 *
	 * @param string $query
	 * @return array[] list of array( name, value )
	 */
	private static function parsePairs( $query ) {
		$pairs = array();

		foreach ( explode( '&', (string) $query ) as $pair ) {
			if ( '' === $pair ) {
				continue;
			}
			$pos   = strpos( $pair, '=' );
			$name  = urldecode( false === $pos ? $pair : substr( $pair, 0, $pos ) );
			$value = false === $pos ? '' : urldecode( substr( $pair, $pos + 1 ) );
			$pairs[] = array( preg_replace( '/\[.*$/', '', $name ), $value );
		}

		return $pairs;
	}

	/**
	 * @param array[] $pairs From parsePairs().
	 * @param array   $patterns
	 * @return bool
	 */
	private static function queryMatches( $pairs, $patterns ) {
		foreach ( $pairs as $pair ) {
			list( $name, $value ) = $pair;

			if ( in_array( $name, (array) $patterns['query_any'], true ) ) {
				return true;
			}

			if ( '' === trim( $value ) ) {
				continue;
			}

			if ( in_array( $name, (array) $patterns['query'], true ) ) {
				return true;
			}

			foreach ( (array) $patterns['extra_params'] as $pattern ) {
				if ( preg_match( self::wildcardRegex( (string) $pattern, true ), $name ) ) {
					return true;
				}
			}
		}

		return false;
	}

	/**
	 * Whether a URL is a search page by the patterns (no WordPress query state).
	 *
	 * @param string     $url
	 * @param array|null $patterns Defaults to searchPatterns().
	 * @return bool
	 */
	public static function urlIsSearchPage( $url, $patterns = null ) {
		$url = (string) $url;
		if ( '' === $url ) {
			return false;
		}

		$patterns = null === $patterns ? self::searchPatterns() : $patterns;
		$parts    = wp_parse_url( $url );
		if ( false === $parts ) {
			return false;
		}

		if ( ! empty( $parts['query'] ) && self::queryMatches( self::parsePairs( $parts['query'] ), $patterns ) ) {
			return true;
		}

		$path = isset( $parts['path'] ) ? rawurldecode( $parts['path'] ) : '';
		if ( '' !== $path ) {
			$segments = array_filter( explode( '/', self::lower( $path ) ), 'strlen' );
			foreach ( (array) $patterns['paths'] as $segment ) {
				if ( in_array( self::lower( (string) $segment ), $segments, true ) ) {
					return true;
				}
			}
			foreach ( (array) $patterns['extra_paths'] as $pattern ) {
				if ( preg_match( self::wildcardRegex( (string) $pattern, false ), $path ) ) {
					return true;
				}
			}
		}

		// Only a browser sends the fragment; kept for URLs passed in from one.
		// `#?s=x`, `#q=x` and hash routes such as `#/search?q=x`.
		if ( ! empty( $parts['fragment'] ) ) {
			$fragment = ltrim( $parts['fragment'], '#?/!' );
			$pos      = strrpos( $fragment, '?' );
			$pairs    = self::parsePairs( false === $pos ? $fragment : substr( $fragment, $pos + 1 ) );
			foreach ( $pairs as $pair ) {
				if ( in_array( $pair[0], (array) $patterns['hash'], true ) && '' !== trim( $pair[1] ) ) {
					return true;
				}
			}
		}

		return false;
	}

	/**
	 * URL of the current front-end page request, or '' for any other request.
	 *
	 * @return string
	 */
	private static function currentPageUrl() {
		if ( is_admin() || wp_doing_ajax() || wp_doing_cron() || ( defined( 'REST_REQUEST' ) && REST_REQUEST ) || isset( $_GET['rest_route'] ) ) {
			return '';
		}
		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			return '';
		}
		if ( empty( $_SERVER['REQUEST_URI'] ) ) {
			return '';
		}

		$path = (string) wp_parse_url( wp_unslash( $_SERVER['REQUEST_URI'] ), PHP_URL_PATH );
		if ( false !== strpos( trailingslashit( $path ), '/' . rest_get_url_prefix() . '/' ) ) {
			return '';
		}

		// REQUEST_URI already holds the site's own subdirectory (/sub/page), and so does
		// home_url(); joining them doubled it. Take only scheme, host and port from
		// home_url() so the path is the same one the browser sees in location.pathname.
		$home = wp_parse_url( home_url() );
		if ( empty( $home['scheme'] ) || empty( $home['host'] ) ) {
			return '';
		}
		$origin = $home['scheme'] . '://' . $home['host'] . ( isset( $home['port'] ) ? ':' . $home['port'] : '' );

		return $origin . '/' . ltrim( wp_unslash( $_SERVER['REQUEST_URI'] ), '/' );
	}

	/**
	 * Whether the current front-end page is a search page, before the filter.
	 *
	 * @return bool
	 */
	private static function currentRequestMatches() {
		$url = self::currentPageUrl();
		if ( '' === $url ) {
			return false;
		}

		if ( did_action( 'parse_query' ) && function_exists( 'is_search' ) && is_search() ) {
			return true;
		}

		return self::urlIsSearchPage( $url );
	}

	/**
	 * Whether Meta must stay silent on the current request because it is a
	 * search page. Front-end page requests only: wp-admin (an order search with
	 * `?s=`), AJAX, REST and cron are never treated as search pages here.
	 *
	 * @return bool
	 */
	public static function blocksCurrentRequest() {
		if ( ! self::searchBlockingEnabled() ) {
			return false;
		}

		$url = self::currentPageUrl();
		if ( '' === $url ) {
			return false;
		}

		/**
		 * Whether the current page is a search page for "Don't track search pages".
		 *
		 * @param bool   $is_search Result of the built-in detection.
		 * @param string $url       Current page URL.
		 */
		return (bool) apply_filters( 'pys_is_search_page', self::currentRequestMatches(), $url );
	}

	/**
	 * Browser settings for public.js: the same patterns, plus the server's
	 * decision when the pys_is_search_page filter changed it.
	 *
	 * @return array
	 */
	public static function jsOptions() {
		if ( ! self::searchBlockingEnabled() ) {
			return array( 'enabled' => false );
		}

		$options = array(
			'enabled'  => true,
			'patterns' => self::searchPatterns(),
		);

		$url = self::currentPageUrl();
		if ( '' !== $url ) {
			$detected = self::currentRequestMatches();
			$filtered = (bool) apply_filters( 'pys_is_search_page', $detected, $url );
			if ( $filtered !== $detected ) {
				$options['override'] = $filtered;
			}
		}

		return $options;
	}

	/**
	 * Whether a Meta event posted by the browser (pys_api_event) comes from a
	 * search page: the page URL the browser sends with it, or the referrer.
	 * Order events (Purchase) are never treated as search page events.
	 *
	 * @param bool $order_event
	 * @return bool
	 */
	public static function ajaxEventFromSearchPage( $order_event = false ) {
		if ( $order_event || ! self::searchBlockingEnabled() ) {
			return false;
		}

		$page_url = '';
		if ( isset( $_POST['url'] ) && is_string( $_POST['url'] ) ) {
			$page_url = esc_url_raw( wp_unslash( $_POST['url'] ) );
		} elseif ( ! empty( $_SERVER['HTTP_REFERER'] ) ) {
			$page_url = esc_url_raw( wp_unslash( $_SERVER['HTTP_REFERER'] ) );
		}

		return self::pageUrlIsSearchPage( $page_url );
	}

	/**
	 * Whether a Meta event that PHP builds during an AJAX request (add to cart,
	 * remove from cart) comes from a search page. The page is the request's
	 * referrer. Order events are never treated as search page events.
	 *
	 * @param bool $order_event
	 * @return bool
	 */
	public static function hookEventFromSearchPage( $order_event = false ) {
		if ( $order_event || ! self::searchBlockingEnabled() || ! wp_doing_ajax() || empty( $_SERVER['HTTP_REFERER'] ) ) {
			return false;
		}

		return self::pageUrlIsSearchPage( esc_url_raw( wp_unslash( $_SERVER['HTTP_REFERER'] ) ) );
	}

	/**
	 * Whether a Meta event posted to the REST routes (pys-facebook/v1/event or
	 * the pys/v1/events batch) comes from a search page: the page URL the
	 * browser sends with it, or the referrer. Order events are never treated as
	 * search page events.
	 *
	 * @param string $page_url    Page the browser sent the event from.
	 * @param bool   $order_event Whether the event belongs to an order.
	 * @return bool
	 */
	public static function restEventFromSearchPage( $page_url, $order_event = false ) {
		if ( $order_event || ! self::searchBlockingEnabled() || ! is_string( $page_url ) ) {
			return false;
		}
		return self::pageUrlIsSearchPage( $page_url );
	}

	/**
	 * @param string $page_url
	 * @return bool
	 */
	private static function pageUrlIsSearchPage( $page_url ) {
		if ( '' === $page_url ) {
			return false;
		}

		/** This filter is documented in SensitiveData::blocksCurrentRequest(). */
		return (bool) apply_filters( 'pys_is_search_page', self::urlIsSearchPage( $page_url ), $page_url );
	}
}

