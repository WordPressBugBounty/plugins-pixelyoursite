<?php

namespace PixelYourSite;

if ( !defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

class Consent {

	private static $_instance;
	private string $consentKey    = "pys_consent";
	private bool   $consentLoaded = false;
	private ?bool  $consentPlugin = null;
	private array  $cookieConsent = array();

	private array $consentData = array(
		'facebook'   => true,
		'ga'         => true,
		'bing'       => true,
		'pinterest'  => true,
		'gtm'        => true,
		'reddit'     => true,
		'openai'     => true,
		// PixelYourSite's own data (047): attribution cookies, and identity data
		// (form data, external ID).
		'pys_cookies' => true,
		'identity'    => true,
	);

	public static function instance(): Consent {

		if ( is_null( self::$_instance ) ) {
			self::$_instance = new self();
		}

		return self::$_instance;
	}

	/**
	 * Consent is resolved on first use, never at construction time.
	 *
	 * @return void
	 */
	private function loadConsent() {

		if ( $this->consentLoaded ) {
			return;
		}

		$has_cookie = false;

		if ( $this->cookieYesActive() ) {

			// CookieYes writes its own cookie from JS; it is the source of truth.
			$this->consentData   = $this->readCookieYesConsent();
			$this->cookieConsent = $this->consentData;
			$has_cookie          = true;

		} elseif ( null !== ( $cookie_notice = $this->readCookieNoticeConsent() ) ) {

			// Cookie Notice keeps the answer in its own cookie; pys_consent may be missing.
			$this->consentData   = array_fill_keys( array_keys( $this->consentData ), $cookie_notice );
			$this->cookieConsent = $this->consentData;
			$has_cookie          = true;

		} elseif ( $this->consentPluginActive() ) {

			// The pys_consent record belongs to a known consent plugin. A site that
			// answers only through the filters has no such record to read.
			if ( isset( $_COOKIE[ $this->consentKey ] ) && !empty( $_COOKIE[ $this->consentKey ] ) ) {

				$consent = json_decode( base64_decode( sanitize_text_field( $_COOKIE[ $this->consentKey ] ) ), true );

				if ( !empty( $consent ) ) {
					$this->consentData   = $consent;
					$this->cookieConsent = $consent;
					$has_cookie          = true;
				} else {
					$this->disableAllPixels();
				}

			} else {
				$this->disableAllPixels();
			}

		} elseif ( WpConsentApi::isActive() ) {

			// The WP Consent API (047): read live from the visitor's cookies on
			// every request; the filters below still apply on top.
			$this->consentData   = WpConsentApi::values( array_keys( $this->consentData ) );
			$this->cookieConsent = array();
			$has_cookie          = true;
		}

		// A record saved by an older version has no entry for identity data:
		// Free has no ad click IDs, so it takes Meta's answer from the same record
		// (identity data defaults to marketing, like Meta).
		if ( $has_cookie && !empty( $this->cookieConsent ) && !array_key_exists( 'identity', $this->cookieConsent ) ) {
			$derived = (bool) ( $this->cookieConsent[ 'facebook' ] ?? false );
			$this->consentData[ 'identity' ]   = $derived;
			$this->cookieConsent[ 'identity' ] = $derived;
		}
		if ( $has_cookie && !empty( $this->cookieConsent ) && !array_key_exists( 'pys_cookies', $this->cookieConsent ) ) {
			$this->consentData[ 'pys_cookies' ] = true; // only the browser writes them; it reads the banner live
		}

		$this->consentLoaded = (bool) did_action( 'plugins_loaded' );

		if ( apply_filters( 'pys_disable_by_gdpr', false ) ) {
			$this->disableAllPixels();

			return;
		}

		$this->applyGdprFilter( array( 'facebook' ), 'pys_disable_facebook_by_gdpr', $has_cookie );
		$this->applyGdprFilter( array( 'ga', 'gtm' ), 'pys_disable_analytics_by_gdpr', $has_cookie );
		$this->applyGdprFilter( array( 'pinterest' ), 'pys_disable_pinterest_by_gdpr', $has_cookie );
		$this->applyGdprFilter( array( 'bing' ), 'pys_disable_bing_by_gdpr', $has_cookie );
		$this->applyGdprFilter( array( 'reddit' ), 'pys_disable_reddit_by_gdpr', $has_cookie );
		$this->applyGdprFilter( array( 'openai' ), 'pys_disable_openai_by_gdpr', $has_cookie );
		$this->applyGdprFilter( array( 'identity' ), 'pys_disable_identity_by_gdpr', $has_cookie );

		// Identity data has no filter of its own in most consent plugins.
		if ( $this->consentPluginActive() && !has_filter( 'pys_disable_identity_by_gdpr' ) ) {
			if ( isConsentMagicPluginActivated() && PYS()->getOption( 'consent_magic_integration_enabled' ) ) {
				// ConsentMagic: follows its Meta category (no Meta filter: CM does not gate Meta).
				$this->consentData[ 'identity' ] = has_filter( 'pys_disable_facebook_by_gdpr' )
					? !apply_filters( 'pys_disable_facebook_by_gdpr', false )
					: true;
			} elseif ( !$has_cookie && $this->pixelFiltersHooked() ) {
				$this->consentData[ 'identity' ] = false;
			}
		}
	}

	/**
	 * Whether a consent plugin answers through the per-pixel filters.
	 *
	 * @return bool
	 */
	private function pixelFiltersHooked(): bool {

		$filters = array(
			'pys_disable_facebook_by_gdpr',
			'pys_disable_analytics_by_gdpr',
			'pys_disable_pinterest_by_gdpr',
			'pys_disable_bing_by_gdpr',
			'pys_disable_reddit_by_gdpr',
			'pys_disable_openai_by_gdpr',
		);

		foreach ( $filters as $filter ) {
			if ( has_filter( $filter ) ) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Whether a site without a supported consent plugin answers through the
	 * GDPR filters, the same ones the browser reads (Borlabs Cookie, a snippet
	 * in the theme). The server sends must obey them like the browser pixel does.
	 *
	 * @return bool
	 */
	private function gdprFiltersHooked(): bool {
		return has_filter( 'pys_disable_by_gdpr' ) || has_filter( 'pys_disable_identity_by_gdpr' ) || $this->pixelFiltersHooked();
	}

	/**
	 * A consent plugin speaks through one of two channels, and only one of them
	 * is present on any given site.
	 *
	 * @param string[] $slugs      Pixels the filter governs.
	 * @param string   $filter     Filter name.
	 * @param bool     $has_cookie Whether the visitor's choice was in the cookie.
	 * @return void
	 */
	private function applyGdprFilter( array $slugs, string $filter, bool $has_cookie ): void {

		if ( has_filter( $filter ) ) {
			$disabled = (bool) apply_filters( $filter, false );

			foreach ( $slugs as $slug ) {
				$this->consentData[ $slug ] = !$disabled;
			}

			return;
		}

		if ( $has_cookie ) {
			return; // the cookie already carries the answer
		}

		foreach ( $slugs as $slug ) {
			$this->consentData[ $slug ] = true;
		}
	}

	/**
	 * Is a supported consent plugin present? Resolved on first use, not at
	 * construction: this file loads before the theme, and pys_cookiebot_active
	 * may be registered in a theme. Cached only once the theme has had its
	 * chance to hook (after_setup_theme); earlier calls are answered but not
	 * remembered.
	 */
	private function consentPluginActive(): bool {
		if ( null !== $this->consentPlugin ) {
			return $this->consentPlugin;
		}
		$active = isCookiebotPluginActivated() || isCookieNoticePluginActivated() || isRealCookieBannerPluginActivated() || isConsentMagicPluginActivated() || isCookieLawInfoPluginActivated();
		if ( did_action( 'after_setup_theme' ) ) {
			$this->consentPlugin = $active;
		}
		return $active;
	}

	/**
	 * CookieYes (not its legacy mode) with the integration switched on.
	 *
	 * @return bool
	 */
	private function cookieYesActive(): bool {
		return isCookieLawInfoPluginActivated()
			&& PYS()->getOption( 'gdpr_cookie_law_info_integration_enabled' )
			&& !( function_exists( 'cky_is_legacy' ) && cky_is_legacy() );
	}

	/**
	 * CookieYes category a pixel belongs to.
	 *
	 * @param string $slug Pixel slug.
	 * @return string
	 */
	private function cookieYesCategory( string $slug ): string {
		if ( 'identity' === $slug ) {
			return (string) ( PYS()->getOption( 'gdpr_cookie_law_info_identity_category' ) ?: 'advertisement' );
		}
		if ( 'pys_cookies' === $slug ) {
			return (string) ( PYS()->getOption( 'gdpr_cookie_law_info_pys_cookies_category' ) ?: 'necessary' );
		}
		return in_array( $slug, array( 'analytics', 'ga', 'gtm' ), true ) ? 'analytics' : 'advertisement';
	}

	/**
	 * Per-pixel consent from the CookieYes / WebToffee cookie. No cookie means
	 * no answer yet, so nothing is allowed.
	 *
	 * @return array
	 */
	private function readCookieYesConsent(): array {

		$raw = '';

		if ( !empty( $_COOKIE[ 'cookieyes-consent' ] ) ) {
			$raw = $_COOKIE[ 'cookieyes-consent' ];
		} elseif ( !empty( $_COOKIE[ 'wt_consent' ] ) ) {
			$raw = $_COOKIE[ 'wt_consent' ];
		}

		$categories = array();

		if ( is_string( $raw ) && '' !== $raw ) {
			foreach ( explode( ',', sanitize_text_field( wp_unslash( $raw ) ) ) as $pair ) {
				$parts = explode( ':', $pair, 2 );

				if ( 2 === count( $parts ) ) {
					$categories[ trim( $parts[ 0 ] ) ] = trim( $parts[ 1 ] );
				}
			}
		}

		$consent = array();

		foreach ( array_keys( $this->consentData ) as $slug ) {
			$category         = $this->cookieYesCategory( $slug );
			// "necessary" is always granted, written or not.
			$consent[ $slug ] = 'necessary' === $category || ( isset( $categories[ $category ] ) && 'yes' === $categories[ $category ] );
		}

		return $consent;
	}

	/**
	 * The visitor's answer as Cookie Notice stores it, when the integration is on.
	 *
	 * @return bool|null Null when there is no answer yet.
	 */
	private function readCookieNoticeConsent(): ?bool {

		if ( !isset( $_COOKIE[ 'cookie_notice_accepted' ] )
			|| !isCookieNoticePluginActivated()
			|| !PYS()->getOption( 'gdpr_cookie_notice_integration_enabled' )
		) {
			return null;
		}

		return 'true' === $_COOKIE[ 'cookie_notice_accepted' ];
	}

	private function disableAllPixels(): void {
		foreach ( $this->consentData as &$pixel ) {
			$pixel = false;
		}

		unset( $pixel );
	}

	/**
	 * A refusal does not always mean silence.
	 *
	 * @param string $pixel Pixel slug.
	 * @return bool
	 */
	public function firesInRestrictedMode( $pixel ): bool {

		switch ( $pixel ) {

			case 'facebook':
				$restricted = (bool) apply_filters( 'pys_meta_ldu_mode', false );
				break;

			case 'reddit':
				$restricted = (bool) apply_filters( 'pys_reddit_ldu_mode', false );
				break;

			case 'openai':
				$restricted = (bool) apply_filters( 'pys_openai_consent_mode', false );
				break;

			case 'ga':
				if ( WpConsentApi::isActive() && WpConsentApi::limitedMode() ) {
					$restricted = true; // Google Consent Mode, advanced, on the WP Consent API card
					break;
				}
				// no break
			case 'gtm':
			case 'google_ads':
				$restricted = has_filter( 'cm_google_consent_mode' )
					|| has_filter( 'pys_analytics_storage_mode' )
					|| has_filter( 'pys_ad_storage_mode' )
					|| has_filter( 'pys_ad_user_data_mode' )
					|| has_filter( 'pys_ad_personalization_mode' );
				break;

			case 'bing':
				$restricted = has_filter( 'cm_bing_consent_mode' )
					|| has_filter( 'pys_bing_ad_storage_mode' )
					|| ( WpConsentApi::isActive() && WpConsentApi::limitedMode() && WpConsentApi::bingSupportsApi() );
				break;

			default:
				$restricted = false;
		}

		return (bool) apply_filters( 'pys_pixel_restricted_mode', (bool) $restricted, $pixel );
	}

	/**
	 * May this pixel report anything at all right now?
	 *
	 * @param string $pixel Pixel slug.
	 * @return bool
	 */
	public function mayFire( $pixel ): bool {
		return $this->checkConsent( $pixel ) || $this->firesInRestrictedMode( $pixel );
	}

	/**
	 * Consent that a real answer stands behind (047; storing identity data needs it).
	 *
	 * @param string $pixel Pixel slug.
	 * @return bool
	 */
	public function hasExplicitConsent( $pixel ): bool {

		if ( !$this->checkConsent( $pixel ) ) {
			return false;
		}

		if ( has_filter( 'pys_check_consent_by_gdpr' ) || has_filter( "pys_disable_{$pixel}_by_gdpr" ) ) {
			$explicit = true;
		} elseif ( WpConsentApi::isActive() ) {
			$explicit = WpConsentApi::explicit( $pixel );
		} elseif ( !$this->consentPluginActive() ) {
			$explicit = true;
		} elseif ( 'identity' === $pixel && isConsentMagicPluginActivated() && PYS()->getOption( 'consent_magic_integration_enabled' ) ) {
			$explicit = true; // answered from the ConsentMagic configuration (the Meta category)
		} else {
			$explicit = isset( $this->cookieConsent[ $pixel ] ) && true === $this->cookieConsent[ $pixel ];
		}

		return (bool) apply_filters( 'pys_explicit_consent', $explicit, $pixel );
	}

	/**
	 * Does anything on the site decide consent: a consent plugin, the filters or the WP Consent API?
	 */
	public function isManaged(): bool {
		return $this->consentPluginActive() || $this->gdprFiltersHooked() || WpConsentApi::isActive();
	}

	/**
	 * Can the browser refuse identity data on this site, i.e. can public.js's
	 * Utils.externalIdConsentGiven() be false? Narrower than isManaged(): a consent
	 * plugin whose PixelYourSite integration is off, or a pixel-only filter, never
	 * blocks the identity there. Site-level checks only, so it is the same for
	 * every visitor (page cache).
	 */
	public function browserGatesIdentity(): bool {
		return WpConsentApi::isActive()
			|| has_filter( 'pys_disable_by_gdpr' )
			|| has_filter( 'pys_disable_identity_by_gdpr' )
			|| ( isCookiebotPluginActivated() && PYS()->getOption( 'gdpr_cookiebot_integration_enabled' ) )
			|| ( isCookieNoticePluginActivated() && PYS()->getOption( 'gdpr_cookie_notice_integration_enabled' ) )
			|| ( isRealCookieBannerPluginActivated() && PYS()->getOption( 'gdpr_real_cookie_banner_integration_enabled' ) )
			|| ( isConsentMagicPluginActivated() && PYS()->getOption( 'consent_magic_integration_enabled' ) )
			|| ( isCookieLawInfoPluginActivated() && PYS()->getOption( 'gdpr_cookie_law_info_integration_enabled' ) );
	}

	public function sourceName(): string {
		if ( WpConsentApi::isActive() ) {
			return 'WP Consent API';
		}
		$dedicated = WpConsentApi::dedicatedPlugin();
		if ( '' !== $dedicated ) {
			return $dedicated;
		}
		return $this->gdprFiltersHooked() ? 'filters' : '';
	}

	public function checkConsent( $pixel ): bool {

		if ( $this->isManaged() ) {
			$this->loadConsent();
		}

		$consented = $this->consentData[ $pixel ] ?? false;

        return (bool) apply_filters( 'pys_check_consent_by_gdpr', $consented, $pixel );
	}
}

/**
 * @return Consent
 */
function Consent(): Consent {
	return Consent::instance();
}

Consent();