<?php

namespace PixelYourSite;

if ( !defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

/**
 * WP Consent API as a consent source (047).
 *
 * Additive: used only when the owner turned the integration on, the WP Consent
 * API plugin is present, no dedicated integration's plugin is active
 * (ConsentMagic, Cookiebot, Cookie Notice, CookieYes, Real Cookie Banner) and a
 * cookie banner actually speaks through the API. Everything else keeps working
 * as before; the existing consent filters are applied on top of these values.
 *
 * Reading rule (same in public.js):
 *   1. the visitor's per-service answer (wp_consent_consented_services), when the banner gives one;
 *   2. the category cookie: allow -> yes, deny -> no, whatever the consent type;
 *   3. no cookie: opt-out type -> yes; any other known type -> no ("functional" -> yes:
 *      banners treat it as always allowed); no type known -> yes, unless the banner
 *      decides the type in the browser and the browser has not told us yet -> no.
 *
 * The type itself (consentType()): the type the browser reported wins over PHP's own,
 * because with Complianz geo-IP only the browser knows the visitor's real region. If
 * the browser reported "none" (the banner set no type within the wait), PHP's own type
 * is used, except on a geo-IP site while a page renders: the cookie lives for the whole
 * session, so it must not stand in for the next page's answer and the type stays
 * unknown there. If the browser has reported nothing yet, the type is unknown on a
 * geo-IP site and PHP's own type elsewhere.
 */
class WpConsentApi {

	/** Categories of the WP Consent API. */
	const CATEGORIES = array( 'functional', 'preferences', 'statistics', 'statistics-anonymous', 'marketing' );

	/** PixelYourSite consent slug => default category. */
	const DEFAULTS = array(
		'facebook'    => 'marketing',
		'ga'          => 'statistics',
		'gtm'         => 'statistics',
		'pinterest'   => 'marketing',
		'bing'        => 'marketing',
		'reddit'      => 'marketing',
		'openai'      => 'marketing',
		'pys_cookies' => 'functional',
		'identity'    => 'marketing',
	);

	/** PixelYourSite consent slug => service name registered with the API. */
	const SERVICES = array(
		'facebook'   => 'facebook-pixel',
		'ga'         => 'google-analytics',
		'gtm'        => 'google-tag-manager',
		'pinterest'  => 'pinterest-tag',
		'bing'       => 'microsoft-advertising',
		'reddit'     => 'reddit-pixel',
		'openai'     => 'openai-pixel',
	);

	/**
	 * Banners tested with PixelYourSite (named on the card). The ones marked
	 * true decide the consent type in the browser only, but only before WPConsent
	 * 1.1.8 (see browserOnlyTypeBanner()).
	 */
	const TESTED_BANNERS = array(
		'complianz-gdpr/complianz-gpdr.php'                         => array( 'Complianz', false ),
		'complianz-gdpr-premium/complianz-gpdr-premium.php'         => array( 'Complianz', false ),
		'wpconsent-cookies-banner-privacy-suite/wpconsent.php'      => array( 'WPConsent', true ),
		'wpconsent-premium/wpconsent-premium.php'                   => array( 'WPConsent', true ),
		'gdpr-cookie-compliance/moove-gdpr.php'                     => array( 'GDPR Cookie Compliance', false ),
		'pressidium-cookie-consent/pressidium-cookie-consent.php'   => array( 'Pressidium', false ),
	);

	/** Other banners on the official list, detected to be named only ("should work"). */
	const OTHER_BANNERS = array(
		'beautiful-and-responsive-cookie-consent/nsc_bar-cookie-consent.php' => 'Beautiful Cookie Consent',
	);

	/** Cookie the browser writes with the consent type it learnt from the banner (session). */
	const TYPE_COOKIE = 'pys_wca_type';

	/** Value of TYPE_COOKIE when the banner set no type within the wait (3 s). */
	const NO_TYPE = 'none';

	private static ?bool $active = null;

	/**
	 * The WP Consent API plugin (or core, one day) is present.
	 */
	public static function apiPresent(): bool {
		return function_exists( 'wp_has_consent' );
	}

	public static function switchOn(): bool {
		return (bool) PYS()->getOption( 'gdpr_wp_consent_api_integration_enabled' );
	}

	public static function limitedMode(): bool {
		return (bool) PYS()->getOption( 'gdpr_wp_consent_api_limited_mode' );
	}

	private static function pluginActive( string $file ): bool {
		if ( !function_exists( 'is_plugin_active' ) ) {
			include_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		return is_plugin_active( $file );
	}

	/**
	 * Names of the active banners that are known to write the API.
	 *
	 * @param bool $tested_only
	 * @return string[]
	 */
	public static function activeBanners( bool $tested_only = false ): array {
		$names = array();
		foreach ( self::TESTED_BANNERS as $file => $data ) {
			if ( self::pluginActive( $file ) ) {
				$names[] = $data[ 0 ];
			}
		}
		if ( !$tested_only ) {
			foreach ( self::OTHER_BANNERS as $file => $name ) {
				if ( self::pluginActive( $file ) ) {
					$names[] = $name;
				}
			}
		}
		return array_values( array_unique( $names ) );
	}

	/**
	 * An active banner decides the consent type in the browser only. That is true
	 * only for WPConsent before 1.1.8; from 1.1.8 it reports the type to PHP
	 * (wp_get_consent_type filter), so waiting for the browser would only delay
	 * every page by the 3 s wait when its banner is switched off.
	 */
	private static function browserOnlyTypeBanner(): bool {
		if ( !defined( 'WPCONSENT_VERSION' ) || version_compare( WPCONSENT_VERSION, '1.1.8', '>=' ) ) {
			return false;
		}
		foreach ( self::TESTED_BANNERS as $file => $data ) {
			if ( $data[ 1 ] && self::pluginActive( $file ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * The Bing add-on reads the API (4.2.7.1+). An older add-on would load Bing
	 * with ad_storage granted, so Bing is then never put in limited mode.
	 */
	public static function bingSupportsApi(): bool {
		return defined( 'PYS_BING_VERSION' ) && version_compare( PYS_BING_VERSION, '4.2.7.1', '>=' );
	}

	public static function phpConsentType(): string {
		return function_exists( 'wp_get_consent_type' ) ? (string) wp_get_consent_type() : '';
	}

	public static function waitForHook(): bool {
		return (bool) apply_filters( 'wp_consent_api_waitfor_consent_hook', false );
	}

	/**
	 * The browser must wait for the banner to define the consent type.
	 */
	public static function typeDecidedInBrowser(): bool {
		return self::waitForHook() || ( '' === self::phpConsentType() && self::browserOnlyTypeBanner() );
	}

	/**
	 * A cookie banner speaks through the API on this site.
	 */
	public static function bannerSpeaks(): bool {
		return '' !== self::phpConsentType() || self::waitForHook() || !empty( self::activeBanners() );
	}

	/**
	 * Name of the dedicated integration's plugin that is active, if any.
	 * Same plugins as Consent::consentPluginActive().
	 */
	public static function dedicatedPlugin(): string {
		if ( isConsentMagicPluginActivated() ) {
			return 'ConsentMagic';
		}
		if ( isCookiebotPluginActivated() ) {
			return 'Cookiebot';
		}
		if ( isCookieLawInfoPluginActivated() ) {
			return 'CookieYes';
		}
		if ( isCookieNoticePluginActivated() ) {
			return 'Cookie Notice';
		}
		if ( isRealCookieBannerPluginActivated() ) {
			return 'Real Cookie Banner';
		}
		return '';
	}

	/**
	 * Is the WP Consent API the consent source on this request?
	 * Answered on every call until WordPress is loaded, then cached.
	 */
	public static function isActive(): bool {
		if ( null !== self::$active ) {
			return self::$active;
		}
		$active = self::switchOn() && self::apiPresent() && '' === self::dedicatedPlugin() && self::bannerSpeaks();
		if ( did_action( 'wp_loaded' ) ) {
			self::$active = $active;
		}
		return $active;
	}

	/** Tests only. */
	public static function reset(): void {
		self::$active = null;
	}

	/**
	 * Category a PixelYourSite slug is mapped to.
	 */
	public static function category( string $slug ): string {
		$slug = self::normalize( $slug );
		$value = PYS()->getOption( "gdpr_wp_consent_api_{$slug}_consent_category" );
		if ( is_string( $value ) && in_array( $value, self::CATEGORIES, true ) ) {
			return $value;
		}
		return self::DEFAULTS[ $slug ] ?? 'marketing';
	}

	/**
	 * analytics (the browser's name) is ga; click IDs without a PYS tag are identity data.
	 */
	private static function normalize( string $slug ): string {
		if ( 'analytics' === $slug ) {
			return 'ga';
		}
		if ( 'click_ids' === $slug ) {
			return 'identity';
		}
		return $slug;
	}

	public static function cookiePrefix(): string {
		if ( class_exists( '\WP_Consent_API' ) && isset( \WP_Consent_API::$config ) && is_object( \WP_Consent_API::$config )
			&& method_exists( \WP_Consent_API::$config, 'consent_cookie_prefix' ) ) {
			return (string) \WP_Consent_API::$config->consent_cookie_prefix();
		}
		return 'wp_consent';
	}

	/**
	 * The consent type the browser reported in TYPE_COOKIE, '' when it reported nothing.
	 */
	private static function browserConsentType(): string {
		if ( empty( $_COOKIE[ self::TYPE_COOKIE ] ) ) {
			return '';
		}
		return sanitize_key( wp_unslash( $_COOKIE[ self::TYPE_COOKIE ] ) );
	}

	/**
	 * True when this request is positively an AJAX or REST call, i.e. the browser
	 * makes it from a page it has already decided on. REST_REQUEST is not defined
	 * yet while we may be asked early, so the path and rest_route are read too. When
	 * in doubt the answer is false (page render: the safe direction, nothing is sent).
	 */
	private static function backgroundRequest(): bool {
		if ( function_exists( 'wp_doing_ajax' ) && wp_doing_ajax() ) {
			return true;
		}
		if ( defined( 'REST_REQUEST' ) && REST_REQUEST ) {
			return true;
		}
		if ( isset( $_GET['rest_route'] ) ) {
			return true;
		}
		$prefix = function_exists( 'rest_get_url_prefix' ) ? rest_get_url_prefix() : 'wp-json';
		$uri    = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_unslash( $_SERVER['REQUEST_URI'] ) : '';
		$path   = (string) parse_url( $uri, PHP_URL_PATH );
		return false !== strpos( rtrim( $path, '/' ) . '/', '/' . $prefix . '/' );
	}

	/**
	 * Consent type known to this request. The browser's report wins over PHP's own
	 * type: with Complianz geo-IP PHP knows only the default region's type, the
	 * visitor's real one is known in the browser only. A browser report of "none"
	 * (the banner set no type within the wait) falls back to PHP's type, and only
	 * when PHP has none either the result is "none". Exception: on a geo-IP site
	 * a page render answers '' (unknown) instead, because the "none" cookie outlives
	 * the page that wrote it and the browser waits again on this one; a background
	 * request (AJAX/REST) comes from a page that has decided already, so it keeps
	 * the fallback. With no report yet: '' on a geo-IP site (unknown, allowed() then
	 * waits), PHP's own type elsewhere.
	 */
	public static function consentType(): string {
		$browser = self::browserConsentType();
		if ( '' !== $browser && self::NO_TYPE !== $browser ) {
			return $browser;
		}
		if ( self::NO_TYPE === $browser ) {
			if ( self::waitForHook() && ! self::backgroundRequest() ) {
				return '';
			}
			$php = self::phpConsentType();
			return '' !== $php ? $php : self::NO_TYPE;
		}
		return self::waitForHook() ? '' : self::phpConsentType();
	}

	private static function categoryCookie( string $category ): ?string {
		$name = self::cookiePrefix() . '_' . $category;
		if ( !isset( $_COOKIE[ $name ] ) ) {
			return null;
		}
		$value = sanitize_text_field( wp_unslash( $_COOKIE[ $name ] ) );
		return in_array( $value, array( 'allow', 'deny' ), true ) ? $value : null;
	}

	/**
	 * The visitor's per-service answer, when the banner records one.
	 */
	private static function serviceAnswer( string $slug ): ?bool {
		if ( !isset( self::SERVICES[ $slug ] ) ) {
			return null;
		}
		$name = self::cookiePrefix() . '_consented_services';
		if ( empty( $_COOKIE[ $name ] ) ) {
			return null;
		}
		$services = json_decode( sanitize_text_field( wp_unslash( $_COOKIE[ $name ] ) ), true );
		if ( !is_array( $services ) || !array_key_exists( self::SERVICES[ $slug ], $services ) ) {
			return null;
		}
		return (bool) $services[ self::SERVICES[ $slug ] ];
	}

	/**
	 * May this slug work, by the reading rule?
	 */
	public static function allowed( string $slug ): bool {
		$slug    = self::normalize( $slug );
		$service = self::serviceAnswer( $slug );
		if ( null !== $service ) {
			return $service;
		}

		$category = self::category( $slug );
		$cookie   = self::categoryCookie( $category );
		if ( 'allow' === $cookie ) {
			return true;
		}
		if ( 'deny' === $cookie ) {
			return false;
		}
		if ( 'functional' === $category ) {
			return true; // banners treat functional as always allowed
		}

		$type = self::consentType();
		if ( '' === $type ) {
			// No type known here: no consent management, unless the banner decides
			// the type in the browser and the browser has not told us yet.
			return !self::typeDecidedInBrowser();
		}
		if ( self::NO_TYPE === $type ) {
			return true; // the browser waited and the banner never set a type
		}
		return false !== strpos( $type, 'optout' );
	}

	/**
	 * The reading rule for a category with no PixelYourSite slug behind it.
	 */
	public static function categoryAllowed( string $category ): bool {
		$cookie = self::categoryCookie( $category );
		if ( null !== $cookie ) {
			return 'allow' === $cookie;
		}
		if ( 'functional' === $category ) {
			return true;
		}
		$type = self::consentType();
		if ( '' === $type ) {
			return !self::typeDecidedInBrowser();
		}
		if ( self::NO_TYPE === $type ) {
			return true;
		}
		return false !== strpos( $type, 'optout' );
	}

	/**
	 * A real answer stands behind the yes (storing IDs needs this). Under the
	 * WP Consent API that is the same answer as allowed(): an allow cookie or a
	 * service yes; opt-out: not refused; no consent type at all: no consent
	 * management, as in the browser (wcaGiven with explicit).
	 */
	public static function explicit( string $slug ): bool {
		return self::allowed( $slug );
	}

	/**
	 * Values for every consent slug PixelYourSite knows.
	 *
	 * @param string[] $slugs
	 * @return array slug => bool
	 */
	public static function values( array $slugs ): array {
		$values = array();
		foreach ( $slugs as $slug ) {
			$values[ $slug ] = self::allowed( $slug );
		}
		return $values;
	}

	/**
	 * Google consent flags from the API values (statistics -> analytics_storage;
	 * Free has no Google Ads tag: the ad signals follow the marketing category).
	 *
	 * @return array signal => 'granted'|'denied'
	 */
	public static function googleFlags(): array {
		$analytics = self::allowed( 'ga' ) ? 'granted' : 'denied';
		$ads       = self::categoryAllowed( 'marketing' ) ? 'granted' : 'denied';
		return array(
			'analytics_storage'  => $analytics,
			'ad_storage'         => $ads,
			'ad_user_data'       => $ads,
			'ad_personalization' => $ads,
		);
	}

	/**
	 * Options for public.js (pysOptions.gdpr.wp_consent_api).
	 */
	public static function jsOptions(): array {
		$categories = array();
		foreach ( array_keys( self::DEFAULTS ) as $slug ) {
			$categories[ $slug ] = self::category( $slug );
		}
		return array(
			'categories'     => $categories,
			'services'       => self::SERVICES,
			'limited_mode'   => self::limitedMode(),
			'bing_limited'   => self::bingSupportsApi(),
			'wait_for_type'  => self::typeDecidedInBrowser(),
			'type'           => self::phpConsentType(),
			'type_cookie'    => self::TYPE_COOKIE,
			'cookie_prefix'  => self::cookiePrefix(),
		);
	}


	/**
	 * Tags shown on the card: the ones this edition and its active add-ons have.
	 */
	public static function hasTag( string $slug ): bool {
		switch ( $slug ) {
			case 'bing':
				return defined( 'PYS_BING_VERSION' );
			case 'pinterest':
				return defined( 'PYS_PINTEREST_VERSION' );
			case 'reddit':
				return defined( 'PYS_REDDIT_VERSION' );
			default:
				return isset( self::DEFAULTS[ $slug ] );
		}
	}

	private static function typeLabel( string $type ): string {
		if ( false !== strpos( $type, 'optout' ) ) {
			return 'opt-out';
		}
		if ( false !== strpos( $type, 'optin' ) ) {
			return 'opt-in';
		}
		return $type;
	}

	/**
	 * Card state: the dedicated plugin that wins (if any) and the "On this site:" line.
	 *
	 * @return array{dedicated: string, status: string, status_class: string}
	 */
	public static function cardState(): array {
		$dedicated = self::dedicatedPlugin();
		$stored_on = self::switchOn();
		$banners   = self::activeBanners();
		$names     = implode( ' and ', $banners );
		$status    = '';

		if ( 'ConsentMagic' === $dedicated ) {
			$status = '<p>' . ( $stored_on ? '<strong class="text-danger">Not in use:</strong> ' : '' )
				. 'ConsentMagic is active and controls PixelYourSite. It passes more than the WP Consent API can: consent rules, Meta and Reddit Limited Data Use, Google and Bing consent mode.</p>'
				. '<p>To share ConsentMagic\'s choices with other plugins, turn on WP Consent API in ConsentMagic\'s settings.</p>';
		} elseif ( '' !== $dedicated ) {
			$own_on = array(
				'Cookiebot'          => 'gdpr_cookiebot_integration_enabled',
				'CookieYes'          => 'gdpr_cookie_law_info_integration_enabled',
				'Cookie Notice'      => 'gdpr_cookie_notice_integration_enabled',
				'Real Cookie Banner' => 'gdpr_real_cookie_banner_integration_enabled',
			);
			$prefix = $stored_on ? '<strong class="text-danger">Not in use:</strong> ' : '';
			$status = PYS()->getOption( $own_on[ $dedicated ] )
				? '<p>' . $prefix . esc_html( $dedicated ) . ' is active and PixelYourSite follows it through its own integration below, so the WP Consent API is not used.</p>'
				: '<p>' . $prefix . esc_html( $dedicated ) . ' is active. Its own integration below is off, and the WP Consent API is not used while ' . esc_html( $dedicated ) . ' is active.</p>';
		} elseif ( !self::apiPresent() ) {
			$waiting = self::activeBanners( true );
			if ( !empty( $waiting ) ) {
				$status = '<p><strong>On this site:</strong> ' . esc_html( implode( ' and ', $waiting ) ) . ', but the WP Consent API plugin is missing. <a href="' . esc_url( admin_url( 'plugin-install.php?s=wp-consent-api&tab=search&type=term' ) ) . '" class="link">Install it</a> to let PixelYourSite follow ' . esc_html( implode( ' and ', $waiting ) ) . '. Until then, all tags fire.</p>';
			}
		} elseif ( !self::bannerSpeaks() ) {
			$status = '<p><strong>On this site:</strong> no cookie banner uses the WP Consent API. All tags fire.</p>';
		} else {
			$type  = self::phpConsentType();
			$label = '' === $names ? 'A cookie banner' : $names;
			if ( '' !== $type ) {
				$label .= ', ' . self::typeLabel( $type );
			} elseif ( self::typeDecidedInBrowser() ) {
				$label .= ', consent type set in the visitor\'s browser';
			}
			if ( !$stored_on ) {
				$status = '<p><strong>On this site:</strong> ' . esc_html( $label ) . '. <strong class="text-danger">The integration is off, so the visitor\'s choice is ignored.</strong></p>';
			} else {
				$tail   = false !== strpos( $type, 'optout' ) ? 'Tags fire until the visitor refuses.' : 'Tags wait for the visitor\'s choice.';
				$status = '<p><strong>On this site:</strong> ' . esc_html( $label ) . '. ' . $tail . '</p>';
			}
			if ( count( $banners ) > 1 ) {
				$status .= '<p><strong class="text-danger">Two cookie banners are active. Keep one.</strong></p>';
			}
		}

		return array( 'dedicated' => $dedicated, 'status' => $status, 'status_class' => '' );
	}

	/**
	 * One notice when a banner writes the API and the integration is off (plan 4.10).
	 * Dismissed through the existing pys_notice_dismiss action (option
	 * pys_core_wca_notice_dismissed_at; the free plugin stores dismissals site-wide).
	 */
	public static function maybeNotice(): void {
		if ( self::switchOn() || !self::apiPresent() || '' !== self::dedicatedPlugin() ) {
			return;
		}
		$banners = self::activeBanners();
		$user_id = get_current_user_id();
		if ( empty( $banners ) || get_option( 'pys_core_wca_notice_dismissed_at' ) ) { // the free plugin stores dismissals site-wide
			return;
		}
		$url = buildAdminUrl( 'pixelyoursite', 'gdpr' );
		?>
		<div class="notice notice-info is-dismissible pys-notice pys_core_wca_notice">
			<p><strong>PixelYourSite:</strong> <?php echo esc_html( implode( ' and ', $banners ) ); ?> shares your visitors' cookie choices through the WP Consent API, but PixelYourSite ignores them.
				<a href="<?php echo esc_url( $url ); ?>" class="notice-link"><strong>TURN ON THE INTEGRATION</strong></a></p>
		</div>
		<script type="application/javascript">
			jQuery( document ).on( 'click', '.pys_core_wca_notice .notice-dismiss', function () {
				jQuery.ajax( {
					url: ajaxurl,
					data: {
						action: 'pys_notice_dismiss',
						nonce: '<?php echo esc_attr( wp_create_nonce( 'pys_notice_dismiss' ) ); ?>',
						user_id: '<?php echo esc_attr( $user_id ); ?>',
						addon_slug: 'core',
						meta_key: 'wca_notice'
					}
				} );
			} );
		</script>
		<?php
	}

	/**
	 * Registration with the API, only while the integration is on (plan 4.6).
	 */
	public static function register(): void {
		if ( !self::switchOn() || !self::apiPresent() ) {
			return;
		}
		$plugins = array( PYS_FREE_PLUGIN_BASENAME );
		// The add-ons run inside PixelYourSite and follow the same consent.
		foreach ( array( 'pixelyoursite-bing/pixelyoursite-bing.php', 'pixelyoursite-pinterest/pixelyoursite-pinterest.php',
			'pixelyoursite-reddit/pixelyoursite-reddit.php', 'pixelyoursite-super-pack/pixelyoursite-super-pack.php' ) as $addon ) {
			if ( self::pluginActive( $addon ) ) {
				$plugins[] = $addon;
			}
		}
		foreach ( apply_filters( 'pys_wp_consent_api_plugins', array() ) as $basename ) {
			$plugins[] = $basename;
		}
		foreach ( $plugins as $basename ) {
			add_filter( "wp_consent_api_registered_{$basename}", '__return_true' );
		}
		add_action( 'init', array( __CLASS__, 'addCookieInfo' ), 30 );
	}

	public static function addCookieInfo(): void {
		if ( !function_exists( 'wp_add_cookie_info' ) ) {
			return;
		}
		$plugin  = 'PixelYourSite';
		$cookies = self::category( 'pys_cookies' );
		$ident   = self::category( 'identity' );
		$own     = array(
			array( 'pys_session_limit', $cookies, '1 hour', 'Session duration for event parameters', 'No' ),
			array( 'pys_start_session', $cookies, 'Session', 'Session start', 'No' ),
			array( 'pys_first_visit', $cookies, 'Session', 'First visit of the session', 'No' ),
			array( 'pys_landing_page', $cookies, '7 days', 'Landing page for attribution', 'No' ),
			array( 'last_pys_landing_page', $cookies, '7 days', 'Last landing page for attribution', 'No' ),
			array( 'pysTrafficSource', $cookies, '7 days', 'Traffic source for attribution', 'No' ),
			array( 'last_pysTrafficSource', $cookies, '7 days', 'Last traffic source for attribution', 'No' ),
			array( 'pys_utm_*', $cookies, '7 days', 'UTM parameters for attribution', 'No' ),
			array( self::TYPE_COOKIE, 'functional', 'Session', 'Consent type reported by the cookie banner', 'No' ),
			array( 'pbid', $ident, '1 year', 'External ID shared with ad platforms', 'Pseudonymous ID' ),
			array( 'pys_advanced_form_data', $ident, (string) pys_advanced_form_data_cookie_days() . ' days', 'Contact details typed in forms, sent to ad platforms for matching', 'Name, email, phone' ),
		);
		foreach ( $own as $c ) {
			wp_add_cookie_info( $c[ 0 ], $plugin, $c[ 1 ], $c[ 2 ], $c[ 3 ], $c[ 4 ] );
		}
		$services = apply_filters( 'pys_wp_consent_api_services', self::SERVICES );
		foreach ( $services as $slug => $service ) {
			if ( isset( self::DEFAULTS[ $slug ] ) ) {
				wp_add_cookie_info( $service, $service, self::category( $slug ), '', 'Tag loaded by PixelYourSite' );
			}
		}
	}
}
