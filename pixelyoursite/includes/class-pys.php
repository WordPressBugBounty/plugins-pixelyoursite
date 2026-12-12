<?php

namespace PixelYourSite;
use Jaybizzle\CrawlerDetect\CrawlerDetect;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * PixelYourSite Core class.
 */
final class PYS extends Settings implements Plugin {
	
	private static $_instance;

	/** @var $eventsManager EventsManager */
	private $eventsManager;

    /** @var $registeredPixels array Registered pixels */
    private $registeredPixels = array();

    /** @var $registeredPlugins array Registered plugins (addons) */
    private $registeredPlugins = array();

    /** @var $updateCheckersRegistered bool Update checkers are registered once per request */
    private $updateCheckersRegistered = false;

    private $adminPagesSlugs = array();
    private $externalId;
    /**
     * @var PYS_Logger
     */
    private $logger;
    private $containers;
    private $crawlerDetect;

    public $general_domain = '';

    private $pixels_loaded = false;

    public static function instance() {

		if ( is_null( self::$_instance ) ) {
			self::$_instance = new self();
		}
		
		return self::$_instance;
		
	}
	
	public function getPluginName() {}

    public function getPluginFile() {}

    public function getPluginVersion() {
        return PYS_FREE_VERSION;
    }
    public function getPluginIcon() {
        return PYS_FREE_PLUGIN_ICON;
    }
    public function adminUpdateLicense() {}
    public function __construct() {
		
	    // initialize settings
	    parent::__construct( 'core' );
    
        /**
         * Update checks must be registered outside of the admin context as well.
         * Hooked on 'admin_init' they never ran under WP-CLI ("wp plugin list",
         * "wp plugin update") nor during WordPress background auto-updates (wp-cron),
         * so our add-ons looked like they had no updates available there.
         *
         * Priority 10 on 'init': self::init() runs at priority 9 and fires
         * 'pys_register_plugins', so $registeredPlugins is filled by then.
         */
        add_action( 'init', array( $this, 'updatePlugin' ), 10 );

        /**
         * REST API requests (remote management tools read the list of updates over
         * them) can not be told apart from front-end ones on 'init': the route is
         * only resolved on 'parse_request'. Priority 9 because rest_api_loaded()
         * serves the request at priority 10 and dies.
         */
        add_action( 'parse_request', array( $this, 'updatePlugin' ), 9 );
	    add_action( 'admin_init', 'PixelYourSite\manageAdminPermissions' );
	    add_action( 'admin_init', 'PixelYourSite\pys_add_privacy_policy_content' );

	    // Priority 9 used to keep things same as on PRO version
        add_action( 'wp', array( $this, 'controllSessionStart'), 10);
        // Callers that still pass is_user_agent_bot() (add-ons) skip crawlers too.
        add_filter( 'pys_rest_skip_bot_events', array( $this, 'skipServerEventsForCrawler' ), 5 );
        // set_pbid() is NOT hooked separately: it reads plugin options, so it must
        // run after init() has called locateOptions(). It is called from init().
        add_action( 'init', array( $this, 'init' ), 9 );
        add_action( 'init', array( $this, 'afterInit' ), 11 );

        add_action( 'admin_menu', array( $this, 'adminMenu' ) );
        add_action( 'admin_enqueue_scripts', array( $this, 'adminEnqueueScripts' ) );
        add_action( 'admin_notices', 'PixelYourSite\adminRenderNotices' );
        // Registered as a closure on purpose. Easy Digital Downloads hooks
        // EDD_Notices::remove_notices() on `admin_notices` at priority 0 and strips
        // every callback whose function is a plain name without "edd" in it, and it
        // counts the WordPress Dashboard as one of its own admin pages. A closure is
        // not a named callback, so the domain block notice survives there.
        add_action( 'admin_notices', function () {
            pys_render_domain_block_admin_notices();
        } );
        add_action( 'admin_init', array( $this, 'adminProcessRequest' ), 11 );
        add_action( 'admin_init', function () {

            // Activate only on PixelYourSite pages
            if (
                isset($_GET['page']) &&
                strpos($_GET['page'], 'pixelyoursite') !== false
            ) {
                ob_start(function ($html) {

                    // Remove all integrity and crossorigin attributes
                    $html = preg_replace('/\s+integrity="[^"]*"/i', '', $html);
                    $html = preg_replace('/\s+crossorigin="[^"]*"/i', '', $html);

                    return $html;
                });
            }
        });

        // run Events Manager
        add_action( 'template_redirect', array( $this, 'managePixels' ), 1);

        // REST endpoint for dynamic (user-specific) pysOptions — registered early
        // so it is available for REST API requests (before template_redirect fires).
        add_action( 'rest_api_init', array( $this, 'register_dynamic_options_route' ) );
        $this->prevent_cron_spawn_on_dynamic_options();

        // track user login event
        add_action('wp_login', [$this,'userLogin'], 10, 2);
        // track user registrations
        add_action( 'user_register', array( $this, 'userRegisterHandler' ) );
	    // permission options custom sanitization functions
	    add_filter( 'pys_core_settings_sanitize_admin_permissions_field', array( $this, 'sanitizeAdminPermissionsField' ) );
	    add_filter( 'pys_core_settings_sanitize_woo_edd_reports_permissions_field', array( $this, 'sanitizeReportsPermissionsField' ) );
	    add_filter( 'pys_core_settings_sanitize_woo_edd_export_permissions_field', array( $this, 'sanitizeExportPermissionsField' ) );

	    add_action( 'wp_ajax_pys_get_gdpr_filters_values', array( $this, 'ajaxGetGdprFiltersValues' ) );
	    add_action( 'wp_ajax_nopriv_pys_get_gdpr_filters_values', array( $this, 'ajaxGetGdprFiltersValues' ) );


        add_action( 'wp_ajax_pys_get_pbid', array( $this, 'get_pbid_ajax' ) );
        add_action( 'wp_ajax_nopriv_pys_get_pbid', array( $this, 'get_pbid_ajax' ) );
        /*
         * Restore settings after COG plugin
         * */
        add_action( 'deactivate_pixel-cost-of-goods/pixel-cost-of-goods.php',array($this,"restoreSettingsAfterCog"));

		/**
		 * For Woo
		 */
		add_action( 'woocommerce_checkout_order_processed', array( $this, 'woo_checkout_process' ), 10, 3 );
	    add_action( 'woocommerce_checkout_update_order_meta', array( $this, 'saveExternalIDInOrder' ), 10, 1 );
	    // Hook for Store API (passes WC_Order object instead of order_id)
	    add_action( 'woocommerce_store_api_checkout_update_order_meta', array( $this, 'saveExternalIDInOrder' ), 10, 1 );

	    /*
	     * Remember which orders this visitor created, so the purchase event still
	     * fires when a payment gateway returns them without the order key.
	     * See pysWooRequestCanAccessOrder() in includes/functions-woo.php.
	     */
	    add_action( 'woocommerce_checkout_order_processed', array( $this, 'woo_remember_session_order' ), 10, 1 );
	    add_action( 'woocommerce_store_api_checkout_order_processed', array( $this, 'woo_remember_session_order' ), 10, 1 );
	    add_action( 'woocommerce_new_order', array( $this, 'woo_remember_session_order' ), 10, 1 );

	    /**
		 * For EDD
		 */
        // Hook for EDD payment insertion to save external_id
        add_action( 'edd_insert_payment', array( $this, 'saveExternalIDInEddOrder' ), 10, 2 );
        add_action( 'edd_insert_payment', __NAMESPACE__ . '\pys_save_client_signals_in_edd_order', 10, 1 );
        add_action( 'edd_anonymize_payment', __NAMESPACE__ . '\pys_anonymize_edd_order_snapshots', 10, 1 );

        if(!$this->isCachePreload()){
			add_action( 'edd_recurring_record_payment', array( $this, 'edd_recurring_payment' ), 10, 1 );
		}

        $this->logger = new PYS_Logger();
        $this->containers = new gtmContainers();
        $this->crawlerDetect = new CrawlerDetect();

        // $general_domain is kept for backwards compatibility only; internal
        // callers use pys_cookie_domain() directly. Populated on 'init'
        // priority 20, not here: it needs
        // getOption( 'track_cookie_for_subdomains' ), which only has its
        // default after locateOptions() runs inside init(). Priority 20 also
        // leaves room for a pys_cookie_domain_override filter on 'init'.
        add_action( 'init', function () {
            $this->general_domain = pys_cookie_domain();
        }, 20 );

        // Meta wants the param builder initialised before fbevents.js, so the
        // pixel finds _fbp already present instead of minting its own. No-op
        // unless the pys_use_capi_param_builder filter turns it on.
        add_action( 'init', array( 'PixelYourSite\ParamBuilderAdapter', 'boot' ), 21 );

        // Opt-in (Meta setting first_request_cookies): _fbp / _fbc in the first
        // HTML response, for anything that reads them before our script runs.
        add_action( 'init', array( 'PixelYourSite\ServerEventHelper', 'writeFirstRequestCookies' ), 22 );
    }

    public function init() {
	    $this->logger->init();
        if (current_user_can( 'manage_pys' ) ) {

            $loggers = [
                'general' => [$this->logger, 'downloadLogFile'],
                'meta'    => [$this->logger, 'downloadLogFile'],
            ];

            $clearLoggers = [
                'clear_plugin_logs' => [$this->logger, 'remove'],
            ];

            if (isPinterestActive() && class_exists('PixelYourSite\Pinterest')){
                $loggers['pinterest'] = [Pinterest()->getLog(), 'downloadLogFile'];
                $clearLoggers['clear_pinterest_logs'] = [Pinterest()->getLog(), 'remove'];
            }

            if (isset($_GET['download_logs']) && array_key_exists($_GET['download_logs'], $loggers)) {
                if (!isset($_GET['_wpnonce_download_logs']) || !wp_verify_nonce($_GET['_wpnonce_download_logs'], 'download_logs_nonce')) {
                    wp_die(__('Invalid nonce', 'pys'));
                }
                $logger = $loggers[$_GET['download_logs']];
                if (is_callable($logger)) {
                    call_user_func($logger);
                } elseif (is_callable([$logger[0], $logger[1]])) {
                    call_user_func([$logger[0], $logger[1]]);
                }
            }

            foreach ($clearLoggers as $key => $logger) {
                if (isset($_GET[$key]) && (is_callable($logger) || (is_callable([$logger[0], $logger[1]]) && method_exists($logger[0], $logger[1])))) {
                    if (!isset($_GET['_wpnonce_clear_logs']) || !wp_verify_nonce($_GET['_wpnonce_clear_logs'], 'clear_logs_nonce')) {
                        wp_die(__('Invalid nonce', 'pys'));
                    }
                    if (is_callable($logger)) {
                        call_user_func($logger);
                    } else {
                        call_user_func([$logger[0], $logger[1]]);
                    }
                    $actual_link = pys_get_request_protocol() . "$_SERVER[HTTP_HOST]$_SERVER[REQUEST_URI]";
                    wp_redirect(remove_query_arg($key, $actual_link));
                    exit;
                }
            }

            if ( isset( $_GET[ 'download_container' ] )) {
                if (!isset($_GET['_wpnonce_template_logs']) || !wp_verify_nonce($_GET['_wpnonce_template_logs'], 'download_template_nonce')) {
                    wp_die(__('Invalid nonce', 'pys'));
                }
                $this->containers->downloadContainerFile($_GET[ 'download_container' ]);
            }
        }


        register_post_type( 'pys_event', array(
            'public' => false,
            'supports' => array( 'title' )
        ) );

	    // initialize options
	    $this->locateOptions(
		    PYS_FREE_PATH . '/includes/options_fields.json',
		    PYS_FREE_PATH . '/includes/options_defaults.json'
	    );

	    // external_id must be resolved as early as possible, but only once the
	    // options above are available, otherwise send_external_id reads as null.
	    $this->set_pbid();

	    // register pixels and plugins (add-ons)
	    do_action( 'pys_register_pixels', $this );
	    do_action( 'pys_register_plugins', $this );

        // load dummy Pinterest plugin for admin UI
	    if ( ! array_key_exists( 'pinterest', $this->registeredPlugins ) ) {
		    /** @noinspection PhpIncludeInspection */
		    require_once PYS_FREE_PATH . '/modules/pinterest/pinterest.php';
	    }

        // load dummy Bing plugin for admin UI
        if ( ! array_key_exists( 'bing', $this->registeredPlugins ) ) {
            /** @noinspection PhpIncludeInspection */
            require_once PYS_FREE_PATH . '/modules/bing/bing.php';
        }

	    // load dummy Reddit plugin for admin UI
	    if ( ! array_key_exists( 'reddit', $this->registeredPlugins ) ) {
		    /** @noinspection PhpIncludeInspection */
		    require_once PYS_FREE_PATH . '/modules/reddit/reddit.php';
	    }

        // maybe disable Facebook for WooCommerce pixel output
	    if ( isWooCommerceActive()
	         && array_key_exists( 'facebook', $this->registeredPixels ) && Facebook()->configured() ) {
		    add_filter( 'facebook_for_woocommerce_integration_pixel_enabled', '__return_false' );
	    }


        if(Facebook()->getOption('test_api_event_code_expiration_at'))
        {
            foreach (Facebook()->getOption('test_api_event_code_expiration_at') as $key => $test_code_expiration_at)
            {
                if(time() >= $test_code_expiration_at)
                {
                    Facebook()->updateOptions(array("test_api_event_code" => array()));
                    Facebook()->updateOptions(array("test_api_event_code_expiration_at" => array()));
                }
            }
        }
        $eventsFormFactory = apply_filters("pys_form_event_factory",[]);
        if(!$eventsFormFactory)
        {
            // Check current option value before updating to avoid unnecessary database updates
            $current_value = $this->getOption('enable_success_send_form');
            if($current_value !== false)
            {
                $options = array(
                    'enable_success_send_form'     => false
                );
                PYS()->updateOptions($options);
            }
        }

        if (isRealCookieBannerPluginActivated()) {

            add_action('RCB/Templates/TechnicalHandlingIntegration', function ( $integration ) {

                $this->handle_rcb_integration($integration, Facebook()->configured(), 'facebook-pixel', PYS_FREE_PLUGIN_FILE);
                $this->handle_rcb_integration($integration, GA()->configured(), 'google-analytics-analytics-4', PYS_FREE_PLUGIN_FILE);
                if(isPinterestActive()){
                    $this->handle_rcb_integration($integration, Pinterest()->configured(), 'pinterest-tag', PYS_PINTEREST_PLUGIN_FILE);
                }
                if(isBingActive()){
                    $this->handle_rcb_integration($integration, Bing()->configured(), 'bing-ads', PYS_BING_PLUGIN_FILE);
                }



            });
        }

        EnrichOrder()->init();

        AjaxHookEventManager::instance()->addHooks();
    }

    private function handle_rcb_integration( $integration, $is_active, $type, $plugin_dir) {

        if (
            $is_active
            && $integration->integrate($plugin_dir, $type)
        ) {
            $integration->setCodeOptIn('');
            $integration->setCodeOptOut('');
        }
    }

    function controllSessionStart(){
        if(PYS()->getOption('session_disable')) return;

        if (is_admin() || PHP_SAPI === 'cli' || session_status() === PHP_SESSION_DISABLED) return;

        // Nothing on these requests renders the PYS front end or reads the visit
        // data, so a session there would only cost a PHPSESSID cookie — which some
        // page caches take as a reason to stop serving cached pages — and a session
        // file nobody ever looks at.
        if ($this->shouldSkipSession()) return;

        // Another plugin already opened the session — reuse it, exactly as before.
        if (session_status() === PHP_SESSION_ACTIVE) {
            $this->populateSessionVisitData();
            return;
        }

        if (headers_sent()) return;

        if ($this->shouldOpenSessionReadOnly()) {
            /*
             * PHP holds an exclusive lock on the session for the whole request,
             * and this hook runs on 'wp', which fires for ?wc-ajax= requests too
             * (WooCommerce dispatches those on 'template_redirect'). A slow
             * request therefore serialised every other AJAX call on the page.
             *
             * read_and_close loads the data and releases the lock immediately:
             * $_SESSION stays populated for reading, so every consumer behaves
             * the same, and session_status() goes back to NONE, so any plugin
             * that needs to write can open the session itself.
             *
             * Writing is deliberately skipped here: it would not persist. The
             * visit data is written on the page request that opened the session,
             * and every reader has a cookie fallback anyway.
             */
            @session_start(array('read_and_close' => true));
            return;
        }

        if (!session_start()) return;
        if (session_status() !== PHP_SESSION_ACTIVE) return;

        $this->populateSessionVisitData();

        // Our session, our writes are done
        session_write_close();
    }

    /**
     * Should the session be opened read-only for this request?
     *
     * True for requests we do not own and only ever read from: WooCommerce's
     * ?wc-ajax= endpoints, admin-ajax, and the REST API.
     *
     * @return bool
     */
    private function shouldOpenSessionReadOnly() {

        $read_only = false;

        if (!empty($_GET['wc-ajax'])) {
            $read_only = true;
        } elseif (defined('WC_DOING_AJAX') && WC_DOING_AJAX) {
            $read_only = true;
        } elseif (defined('REST_REQUEST') && REST_REQUEST) {
            $read_only = true;
        } elseif (function_exists('wp_doing_ajax') && wp_doing_ajax()) {
            $read_only = true;
        }

        /**
         * filter pys_session_read_only
         * Escape hatch for setups that need the session writable on AJAX.
         *
         * @param bool $read_only
         */
        return (bool) apply_filters('pys_session_read_only', $read_only);
    }

    /**
     * Requests that never render the PYS front end, so nothing on them needs the
     * session at all.
     *
     * @return bool
     */
    private function shouldSkipSession() {

        $skip = is_robots()
                || is_feed()
                || is_trackback()
                || ( function_exists('is_favicon') && is_favicon() )
                || (bool) get_query_var('sitemap');

        /**
         * filter pys_skip_session
         *
         * @param bool $skip
         */
        return (bool) apply_filters('pys_skip_session', $skip);
    }

    /**
     * May this request's URL become the visitor's landing page?
     *
     * Only a page the visitor actually navigated to may. The browser fetches
     * /favicon.ico on its own and WordPress answers it; a broken <img> path falls
     * through to a WordPress 404; feed readers and oEmbed iframes are not
     * navigation either. Without this check the first such request won the
     * LandingPage slot for the whole session — populateSessionVisitData() only ever
     * writes once — and every server-side event and every order for that visitor
     * then reported it as the entry point. Verified: a bare /favicon.ico request
     * was enough to make it the landing page.
     *
     * A 404 is excluded on purpose. It is a real navigation, so the URL is not
     * meaningless, but on a standard WordPress rewrite every missing asset path
     * also ends up here, and those outnumber the genuine broken inbound links.
     * Use the filter below to record them anyway.
     *
     * @return bool
     */
    private function shouldRecordVisitData() {

        $record = ! is_404()
                  && ! is_embed()
                  && ! $this->shouldSkipSession()
                  && ( ! isset($_SERVER['REQUEST_METHOD'])
                       || strtoupper((string) $_SERVER['REQUEST_METHOD']) === 'GET' );

        /**
         * filter pys_record_visit_data
         * Escape hatch for setups where an excluded request type really is an entry
         * point (a feed-only funnel, a 404 URL used as a campaign landing page).
         *
         * @param bool $record
         */
        return (bool) apply_filters('pys_record_visit_data', $record);
    }

    /**
     * Store the visit data we keep in the PHP session.
     * Requires an active, writable session.
     */
    private function populateSessionVisitData() {

        if (!$this->shouldRecordVisitData()) return;

        if (empty($_SESSION['TrafficSource'])) {
            $_SESSION['TrafficSource'] = getTrafficSource();
        }
        if (empty($_SESSION['LandingPage'])) {
            $_SESSION['LandingPage'] = pys_get_current_page_url(false);
        }
        if (empty($_SESSION['TrafficUtms'])) {
            $_SESSION['TrafficUtms'] = getUtms();
        }
        if (empty($_SESSION['TrafficUtmsId'])) {
            $_SESSION['TrafficUtmsId'] = getUtmsId();
        }
    }

    function get_pbid(){
        return $this->externalId;
    }
    function set_pbid() {
        if ( ! EventsManager::isTrackExternalId() ) {
            return;
        }

        $user = wp_get_current_user();
        if ( $user ) {
            $userExternalId = $user->get( 'external_id' );
            if ( ! empty( $userExternalId ) ) {
                $this->externalId = $userExternalId;
                return;
            }
        }

        if ( ! empty( $_COOKIE['pbid'] ) ) {
            $this->externalId = sanitize_text_field( wp_unslash( $_COOKIE['pbid'] ) );
            return;
        }

        // No cookie yet (or ever): derive the id from the request itself, so
        // the page render, the dynamic-options reply, pys_get_pbid and the
        // server events all name this browser the same way on its first
        // page view. Replaces the random mint and the IP-keyed transient,
        // which handed one id to everyone behind one address.
        $this->externalId = pys_visitor_key();
    }

    public function get_pbid_ajax(){
        if ( ! defined('DOING_AJAX') || ! DOING_AJAX ) {
            return;
        }

        if ( $this->skip_server_events_for_bot() ) {
            wp_send_json_error( array( 'reason' => 'bot' ) );
        }

        if ( ! EventsManager::isTrackExternalId() ) {
            wp_send_json_error( array( 'reason' => 'external_id_disabled' ) );
        }

        // Defensive: external_id is normally set in init(), but never leave the
        // request without a reply — the caller would get admin-ajax's bare "0".
        if ( empty( $this->externalId ) ) {
            $this->set_pbid();
        }

        if ( empty( $this->externalId ) ) {
            wp_send_json_error( array( 'reason' => 'no_external_id' ) );
        }

        wp_send_json_success( array( 'pbid' => $this->externalId ) );
    }
    public function adminSinglePage()
    {
        $this->adminResetSettings();
        include 'views/html-wrapper-single-page.php';
    }
	/**
	 * Extend options after post types are registered
	 */
    public function afterInit() {

	    // add available public custom post types to settings
	    foreach ( get_post_types( array( 'public' => true, '_builtin' => false ), 'objects' ) as $post_type ) {

		    // skip product post type when WC is active
		    if ( isWooCommerceActive() && $post_type->name == 'product' ) {
			    continue;
		    }

		    // skip download post type when EDD is active
		    if ( isEddActive() && $post_type->name == 'download' ) {
			    continue;
		    }

		    $this->addOption( 'general_event_on_' . $post_type->name . '_enabled', 'checkbox', false );

	    }

    }

	/**
	 * @param Pixel|Settings $pixel
	 */
    public function registerPixel( &$pixel ) {
        // No Agency Mode gate here on purpose: in the free plugin a Hard block
        // changes nothing about tracking, not even for a blocked add-on. See
        // is_hard_blocked().
        if(!is_admin() && !PYS()->getOption('enable_all_tracking_ids') && $pixel->getSlug() != 'gtm'){
            return;
        }
        switch ($pixel->getSlug()) {
            case 'pinterest':
                if(!isPinterestVersionIncompatible()){
                    $this->registeredPixels[ $pixel->getSlug() ] = $pixel;
                }
                else{
                    $minVersion = PYS_FREE_PINTEREST_MIN_VERSION;
                    add_action( 'wp_head', function() use ($minVersion) {
                        echo "<script type='application/javascript' id='pys-pinterest-version-incompatible'>console.warn('You are using incompatible version of PixelYourSite Pinterest Add-On. PixelYourSite PRO requires at least PixelYourSite Pinterest Add-On $minVersion. Please, update to latest version.');</script>\r\n";
                    } );
                }
                break;
            case 'bing' :
                if(!isBingVersionIncompatible()){
                    $this->registeredPixels[ $pixel->getSlug() ] = $pixel;
                }
                else{
                    $minVersion = PYS_FREE_BING_MIN_VERSION;
                    add_action( 'wp_head', function() use ($minVersion) {
                        echo "<script type='application/javascript' id='pys-bing-version-incompatible'>console.warn('You are using incompatible version of PixelYourSite Bing Add-On. PixelYourSite PRO requires at least PixelYourSite Bing Add-On $minVersion. Please, update to latest version.');</script>\r\n";
                    } );
                }
                break;
            default :
                $this->registeredPixels[ $pixel->getSlug() ] = $pixel;
                break;
        }
    }

    /**
     * Hook
     * @param String $user_login
     * @param \WP_User $user
     * @throws \JsonException
     */
    function userLogin($user_login, $user) {
        // Delete all existing rows first (clears accumulated duplicates for any role,
        // including excluded roles whose cleanup never fires via the event pipeline).
        // Then insert a single unique row to prevent race-condition duplicates.
        delete_user_meta( $user->ID, 'pys_just_login' );
        add_user_meta( $user->ID, 'pys_just_login', true, true );

		// The account keeps the id this browser was using. Only the cookie's own
		// value: the id this request resolved is the shared visitor key.
		if ( ! empty( $_COOKIE['pbid'] ) ) {
			pys_append_user_external_id( $user->ID, sanitize_text_field( wp_unslash( $_COOKIE['pbid'] ) ) );
		}

		if ( !pys_advanced_form_data_cookie_disabled() ) {
			$user_persistence_data = get_persistence_user_data( $user->user_email, $user->first_name, $user->last_name, '' );
			$userData = array(
				'first_name' => $user_persistence_data[ 'fn' ],
				'last_name'  => $user_persistence_data[ 'ln' ],
				'email'      => $user_persistence_data[ 'em' ],
				'phone'      => $user_persistence_data[ 'tel' ]
			);
			pys_set_advanced_form_data_cookie( $userData );
		}
    }

    public function userRegisterHandler( $user_id ) {

        if ( PYS()->getOption( 'automatic_event_signup_enabled' )
        ) {
            update_user_meta( $user_id, 'pys_complete_registration', true );
        }

    }

	/**
	 * Return array of registered pixels
	 *
	 * @return array
	 */
	public function getRegisteredPixels() {
		return $this->registeredPixels;
	}

	/**
	 * Return a single registered pixel by its slug, or null when that pixel is
	 * not registered (add-on missing or an incompatible version).
	 *
	 * @param string $slug
	 *
	 * @return Pixel|Settings|null
	 */
	public function getRegisteredPixel( $slug ) {
		return $this->registeredPixels[ $slug ] ?? null;
	}

	/**
	 * @param Pixel|Settings $plugin
	 */
	public function registerPlugin( &$plugin ) {
		$this->registeredPlugins[ $plugin->getSlug() ] = $plugin;
	}

	/**
	 * Return array of registered plugins
	 *
	 * @return array
	 */
    public function getRegisteredPlugins() {
	    return $this->registeredPlugins;
    }

    /**
     * WordPress spawns cron on the 'init' hook, before the REST router gets a
     * chance to dispatch. With ALTERNATE_WP_CRON enabled, spawn_cron() answers
     * the current request with a 302 to the same URL + ?doing_wp_cron=... and
     * runs cron inline, so the front-end fetch() for dynamic-options receives a
     * redirect where it expects JSON (and every page load pays for a synchronous
     * cron run plus an extra round trip). Cron has plenty of other requests to
     * piggyback on, so skip spawning it for this one route. Core does the same
     * for the customizer, see WP_Customize_Manager::setup_theme().
     */
    private function prevent_cron_spawn_on_dynamic_options() {

        if ( ! defined( 'ALTERNATE_WP_CRON' ) || ! ALTERNATE_WP_CRON ) {
            return;
        }

        if ( empty( $_SERVER['REQUEST_URI'] ) ) {
            return;
        }

        $route = 'pys/v1/dynamic-options';
        $path  = untrailingslashit( (string) wp_parse_url( wp_unslash( $_SERVER['REQUEST_URI'] ), PHP_URL_PATH ) );

        // Pretty permalinks give /wp-json/pys/v1/dynamic-options, plain ones
        // give /?rest_route=/pys/v1/dynamic-options.
        $is_route = substr( $path, - strlen( $route ) ) === $route
            || ( isset( $_GET['rest_route'] ) && trim( wp_unslash( $_GET['rest_route'] ), '/' ) === $route );

        if ( $is_route ) {
            remove_action( 'init', 'wp_cron' );
        }

    }

    /**
     * Open the visitor's session read-only for the dynamic-options request.
     *
     * controllSessionStart() cannot do this: it hangs on 'wp', and 'wp' never fires
     * for a REST request — rest_api_loaded() serves the route and dies inside
     * parse_request(), before WP::main() gets that far. Without this the endpoint
     * sees no visit data at all on a site where PYS is the only consumer of the
     * session, and the landing page it reports comes back empty.
     *
     * Read-only on purpose: this request only reads. The visit data is written on the
     * page view that opened the session, and read_and_close releases the lock at once
     * instead of holding it for the whole request.
     *
     * @return void
     */
    private function openSessionForRead() {

        if ( PYS()->getOption( 'session_disable' ) ) {
            return;
        }

        if ( PHP_SAPI === 'cli' || session_status() !== PHP_SESSION_NONE || headers_sent() ) {
            return;
        }

        // Read an existing session, never start a new one. session_start() would hand
        // out a PHPSESSID to a visitor who has none — a cookie for nothing, and one
        // that some page caches treat as a reason to stop serving cached pages.
        $session_cookie = session_name();
        if ( empty( $session_cookie ) || empty( $_COOKIE[ $session_cookie ] ) ) {
            return;
        }

        @session_start( array( 'read_and_close' => true ) );
    }

    public function register_dynamic_options_route() {
        register_rest_route( 'pys/v1', '/dynamic-options', array(
            'methods'             => \WP_REST_Server::READABLE,
            'callback'            => array( $this, 'serve_dynamic_options' ),
            'permission_callback' => '__return_true',
        ) );
    }

    public function serve_dynamic_options( $request ) {

        // Before anything else, so the visit data below has something to read.
        $this->openSessionForRead();

        nocache_headers();

        // WordPress resets the current user to 0 for any REST request that
        // does not carry an X-WP-Nonce / _wpnonce (see rest_cookie_check_errors
        // in wp-includes/rest-api.php). Because this endpoint is called from a
        // cached page that intentionally has no nonce in the HTML, we must
        // restore the user manually by re-validating the auth cookie ourselves.
        if ( ! is_user_logged_in() ) {
            $cookie_user_id = wp_validate_auth_cookie( '', 'logged_in' );
            if ( $cookie_user_id ) {
                wp_set_current_user( $cookie_user_id );
            }
        }

        if ( $this->is_user_agent_bot() ) {
            return new \WP_REST_Response( array(), 200 );
        }

        $pys_analytics_storage_mode  = has_filter( 'pys_analytics_storage_mode' );
        $pys_ad_storage_mode         = has_filter( 'pys_ad_storage_mode' );
        $pys_ad_user_data_mode       = has_filter( 'pys_ad_user_data_mode' );
        $pys_ad_personalization_mode = has_filter( 'pys_ad_personalization_mode' );

        $dynamic = array(
            'ajax_event'   => wp_create_nonce( 'ajax-event-nonce' ),
            'cache_bypass' => time(),

            // Landing page, traffic source and UTMs are not returned here either.
            // The front end owns them (see the note in EventsManager::outputData()),
            // so this endpoint would only be a second, competing source of truth.
            // Emptied rather than removed for the same reason as there: the front end
            // assigns this object wholesale over options.tracking_analytics, and an
            // older public.js dereferences the inner keys unguarded.
            /*
             * These DO travel here, unlike in the HTML, where they stay empty (see the
             * note in EventsManager::outputData()). This response is per visitor and
             * carries nocache_headers(), so it is the one channel where the server may
             * hand over the session copy without a page cache turning it into
             * everybody's data. It is what gives a visitor whose cookies a consent
             * manager has blocked any visit data at all. The front end prefers its own
             * cookie, falls back to these, and only then to the current URL.
             */
            'tracking_analytics' => array(
                'TrafficLanding' => sanitize_url( explode( '?',
                    $_SESSION['LandingPage'] ?? $_COOKIE['pys_landing_page'] ?? '' )[0] ),
                'TrafficSource'  => sanitize_text_field(
                    $_SESSION['TrafficSource'] ?? $_COOKIE['pysTrafficSource'] ?? '' ),
                'TrafficUtms'    => getUtms(),
                'TrafficUtmsId'  => getUtmsId(),
            ),

            'gdpr_dynamic' => array(
                'all_disabled_by_api'        => apply_filters( 'pys_disable_by_gdpr', false ),
                'facebook_disabled_by_api'   => apply_filters( 'pys_disable_facebook_by_gdpr', false ),
                'analytics_disabled_by_api'  => apply_filters( 'pys_disable_analytics_by_gdpr', false ),
                'google_ads_disabled_by_api' => apply_filters( 'pys_disable_google_ads_by_gdpr', false ),
                'pinterest_disabled_by_api'  => apply_filters( 'pys_disable_pinterest_by_gdpr', false ),
                'bing_disabled_by_api'       => apply_filters( 'pys_disable_bing_by_gdpr', false ),
                'reddit_disabled_by_api'     => apply_filters( 'pys_disable_reddit_by_gdpr', false ),
                'openai_disabled_by_api'     => apply_filters( 'pys_disable_openai_by_gdpr', false ),
                'identity_disabled_by_api'   => apply_filters( 'pys_disable_identity_by_gdpr', false ),
                'externalID_disabled_by_api' => apply_filters( 'pys_disable_externalID_by_gdpr', false ),
                'analytics_storage_value'    => $pys_analytics_storage_mode
                    ? ( apply_filters( 'pys_analytics_storage_mode', true ) ? 'granted' : 'denied' ) : null,
                'ad_storage_value'           => $pys_ad_storage_mode
                    ? ( apply_filters( 'pys_ad_storage_mode', true ) ? 'granted' : 'denied' ) : null,
                'ad_user_data_value'         => $pys_ad_user_data_mode
                    ? ( apply_filters( 'pys_ad_user_data_mode', true ) ? 'granted' : 'denied' ) : null,
                'ad_personalization_value'   => $pys_ad_personalization_mode
                    ? ( apply_filters( 'pys_ad_personalization_mode', true ) ? 'granted' : 'denied' ) : null,
            ),

            'cookie' => array(
                'disabled_all_cookie'                => apply_filters( 'pys_disable_all_cookie', false ),
                'disabled_start_session_cookie'      => apply_filters( 'pys_disabled_start_session_cookie', false ),
                'disabled_advanced_form_data_cookie' => pys_advanced_form_data_cookie_disabled(),
                'disabled_landing_page_cookie'       => apply_filters( 'pys_disable_landing_page_cookie', false ),
                'disabled_first_visit_cookie'        => apply_filters( 'pys_disable_first_visit_cookie', false ),
                'disabled_trafficsource_cookie'      => apply_filters( 'pys_disable_trafficsource_cookie', false ),
                'disabled_utmTerms_cookie'           => apply_filters( 'pys_disable_utmTerms_cookie', false ),
                'disabled_utmId_cookie'              => apply_filters( 'pys_disable_utmId_cookie', false ),
            ),
        );

        /*
         * Per-pixel user data (advanced matching) that outputData() emptied out of
         * the cached HTML. The values are re-read from getPixelOptions() so they
         * are byte-identical to what the page would have printed, which also means
         * add-ons need no changes to take part — they only have to appear in
         * getDynamicUserDataKeys().
         *
         * Only the PII keys from that map are taken. Everything else the pixel
         * returns is deliberately ignored: this request's URL is the endpoint, not
         * the page, so context-dependent values (WPML language for pixelIds, order
         * data, SuperPack tag rules) would not be trustworthy here.
         */
        $pixels = array();

        foreach ( getDynamicUserDataKeys() as $slug => $keys ) {

            $pixel = $this->getRegisteredPixel( $slug );
            if ( ! $pixel || ! $pixel->configured() ) {
                continue;
            }

            $pixel_options = $pixel->getPixelOptions();

            foreach ( $keys as $key ) {
                // Ship a key only when there is something in it. An empty value
                // would overwrite the inline data on pages we never stripped.
                if ( ! empty( $pixel_options[ $key ] ) ) {
                    $pixels[ $slug ][ $key ] = $pixel_options[ $key ];
                }
            }
        }

        if ( ! empty( $pixels ) ) {
            $dynamic['pixels'] = $pixels;
        }

        $response = new \WP_REST_Response( $dynamic, 200 );
        $response->header( 'Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0' );
        $response->header( 'Pragma', 'no-cache' );
        $response->header( 'X-Robots-Tag', 'noindex' );
        /*
         * This response is identity-specific: never let a shared cache key it by
         * URL alone. Origin is listed too because setting a header on the response
         * replaces any same-named one, and REST CORS handling may have sent
         * 'Vary: Origin' — we must not drop it.
         */
        $response->header( 'Vary', 'Cookie, Origin' );
        return $response;
    }

	/**
	 * Front-end entry point
	 */
    public function managePixels() {

        if ( $this->pixels_loaded ) {
            return;
        }
        $this->pixels_loaded = true;

        if (defined('DOING_AJAX') && DOING_AJAX) {
            return;
        }

        // disable Events Manager on Customizer and preview mode
        if (is_admin() || is_customize_preview() || is_preview()) {
            return;
        }

        // Note: We intentionally DON'T disable Events Manager for bots
        // Reasons:
        // 1. Bots don't execute JavaScript, so no actual tracking happens for them
        // 2. If we disable Events Manager for bots, cached pages won't have tracking scripts
        // 3. Real users would then get cached pages WITHOUT tracking (critical issue!)
        // 4. It's better to include tracking scripts in HTML (even for bots) to ensure
        //    cached pages always have tracking for real users
        // 5. The minimal overhead of including scripts in HTML for bots is acceptable
        //    compared to the risk of breaking tracking for real users


        // disable Events Manager on Elementor editor
        if (did_action('elementor/preview/init')
            || did_action('elementor/editor/init')
            || (isset( $_GET['action'] ) && $_GET['action'] == 'piotnetforms') // skip preview for piotnet forms plugin
        ) {
            return;
        }

        // disable Events Manager on Divi Builder
        if (function_exists('et_core_is_fb_enabled') && et_core_is_fb_enabled()) {
            return;
        }

        if(PYS()->getOption( 'block_ip_enabled') && in_array($this->get_user_ip(), PYS()->getOption('blocked_ips')))
        {
            return;
        }

        $theme = wp_get_theme(); // gets the current theme
        if ( ('Bricks' == $theme->name || 'Bricks' == $theme->parent_theme) && isset($_GET['bricks']) && $_GET['bricks']=='run') {
            return;
        }

    	// output debug info
        if(!PYS()->getOption( 'hide_version_plugin_in_console')) {
            add_action('wp_head', function () {
                echo "<script type='application/javascript'  id='pys-version-script'>console.log('PixelYourSite Free version " . PYS_FREE_VERSION . "');</script>\r\n";
            }, 1);
        }

	    if ( isDisabledForCurrentRole() ) {
	    	return;
	    }
        // setup events
        $this->eventsManager = new EventsManager();
	    // at least one pixel should be configured
	    if ( ! Facebook()->configured() && ! GA()->configured() && ! Pinterest()->configured() && ! Bing()->configured() ) {
            if(!PYS()->getOption( 'hide_version_plugin_in_console')) {
                add_action('wp_head', function () {
                    echo "<script type='application/javascript' id='pys-config-warning-script'>console.warn('PixelYourSite: no pixel configured.');</script>\r\n";
                });
            }
	    	return;
	    }
    }

    /**
     * The visitor's address, for local bookkeeping.
     *
     * Resolved by pys_resolve_client_ip() (see functions-client-ip.php), which
     * also dropped HTTP_CLIENT_IP — consulted here before REMOTE_ADDR even
     * though anyone can send it — and added Pro's header coverage. A private
     * address is fine here: the caller is blocked_ips. Anything sent to an ad
     * platform as client_ip_address must use pys_client_ip_for_capi(), which
     * returns '' instead of an address that cannot match. The visitor id
     * (pys_visitor_key()) reads pys_resolve_client_ip() directly.
     *
     * @return string
     */
    function get_user_ip() {
        $ip = pys_resolve_client_ip( $_SERVER, false );

        if ( '' === $ip ) {
            return (string) apply_filters( 'pys_client_ip', '127.0.0.1', 'fallback' );
        }

        /**
         * Filters the resolved client IP address.
         *
         * @param string $ip     Resolved IP address.
         * @param string $header Kept for parity with Pro; now always 'resolved'.
         */
        return (string) apply_filters( 'pys_client_ip', $ip, 'resolved' );
    }

    /**
     * Crawler user-agent substrings (matched case-insensitively). Shared by the
     * server-side check and by the JS bot check (see get_js_bot_detection_options()).
     *
     * @return string[]
     */
    public function get_bot_user_agents() {
        return array(
            'YandexBot', 'YandexAccessibilityBot', 'YandexMobileBot', 'YandexDirectDyn', 'YandexScreenshotBot',
            'YandexImages', 'YandexVideo', 'YandexVideoParser', 'YandexMedia', 'YandexBlogs',
            'YandexFavicons', 'YandexWebmaster', 'YandexPagechecker', 'YandexImageResizer', 'YandexAdNet',
            'YandexDirect', 'YaDirectFetcher', 'YandexCalendar', 'YandexSitelinks', 'YandexMetrika',
            'YandexNews', 'YandexNewslinks', 'YandexCatalog', 'YandexAntivirus', 'YandexMarket',
            'YandexVertis', 'YandexForDomain', 'YandexSpravBot', 'YandexSearchShop', 'YandexMedianaBot',
            'YandexOntoDB', 'YandexOntoDBAPI', 'Googlebot', 'Googlebot-Image', 'Googlebot-News',
            'Googlebot-Video', 'Mediapartners-Google', 'AdsBot-Google', 'Chrome-Lighthouse', 'Lighthouse',
            'Mail.RU_Bot', 'bingbot', 'Accoona', 'ia_archiver', 'Ask Jeeves', 'OmniExplorer_Bot',
            'W3C_Validator', 'WebAlta', 'YahooFeedSeeker', 'Yahoo!', 'Ezooms', 'Tourlentabot', 'MJ12bot',
            'AhrefsBot', 'SearchBot', 'SiteStatus', 'Nigma.ru', 'Baiduspider', 'Statsbot', 'SISTRIX',
            'AcoonBot', 'findlinks', 'proximic', 'OpenindexSpider', 'statdom.ru', 'Exabot', 'Spider',
            'SeznamBot', 'oBot', 'C-T bot', 'Updownerbot', 'Snoopy', 'heritrix', 'Yeti', 'DomainVader',
            'DCPbot', 'PaperLiBot', 'APIs-Google', 'AdsBot-Google-Mobile', 'AdsBot-Google-Mobile-Apps',
            'FeedFetcher-Google', 'Google-Read-Aloud', 'DuplexWeb-Google', 'Storebot-Google',
            'ClaudeBot', 'SeekportBot', 'GPTBot', 'Applebot',
            'DuckDuckBot', 'Sogou', 'facebookexternalhit', 'Swiftbot', 'Slurp', 'CCBot', 'Go-http-client',
            'Sogou Spider', 'Facebot', 'Alexa Crawler', 'Cốc Cốc Bot', 'Majestic-12', 'SemrushBot',
            'DotBot', 'Qwantify', 'Pinterestbot', 'Pinterest/0.', 'GrapeshotCrawler', 'archive.org_bot', 'LinkpadBot',
            'uptimebot', 'Wget', 'curl', 'Google-Structured-Data-Testing-Tool', 'Google-PageSpeed Insights',
            'Google-Site-Verification', 'BingPreview', 'Slackbot', 'TelegramBot', 'DiscordBot', 'WhatsApp',
            'RedditBot', 'Yahoo! Slurp', 'Tumblr/14.', 'PetalBot', 'FlipboardProxy', 'LinkedInBot',
            'SkypeUriPreview', 'Google-Firebase-Storage', 'BitlyBot', 'FeedlyBot', 'AppleNewsBot',
            'ZyBorg', 'ia_archiver-web.archive.org', 'Mediatoolkitbot', 'DeuSu', 'SMTBot', 'MegaIndex.ru',
            'Seomoz', 'BLEXBot', 'YisouSpider', '360Spider', 'AddThis', 'TweetmemeBot', 'ContextAd Bot',
            'Screaming Frog SEO Spider', 'Nutch', 'Baiduspider-image', 'Panscient.com', 'Twitterbot',
            'YoudaoBot', 'OpenSiteExplorer', 'Linkfluence', 'YaK', 'ContentKing', 'Spinn3r', 'PhantomJS',
            'HeadlessChrome', 'snapchat_preview', 'Snap URL Preview', 'Pingdom', 'Googlebot-Mobile', 'Barkrowler',
            // CrawlerDetect does not flag a bare "meta-externalads/1.1".
            'meta-externalads', 'meta-externalagent',
            // FastPixel page optimizer: headless Chrome with a custom UA, webdriver off.
            'FastPixel'
        );
    }

    /**
     * Bot detection settings printed in <head> (EventsManager::outputBotDetection()).
     * Identical for every visitor, so it is safe in cached HTML.
     *
     * 'webdriver' => true treats navigator.webdriver === true as a bot. Sites whose
     * own automated tests (Playwright/Selenium/Cypress) must fire pixels can set it
     * to false through the pys_js_bot_detection_options filter.
     *
     * The filter result is normalised: a non-array falls back to the defaults,
     * enabled/webdriver are bools (webdriver defaults to true when omitted),
     * agents/excluded are lists (anything else becomes an empty list).
     *
     * @return array
     */
    public function get_js_bot_detection_options() {
        $agents = array();
        foreach ( $this->get_bot_user_agents() as $agent ) {
            $agent = strtolower( trim( (string) $agent ) );
            if ( $agent !== '' ) {
                $agents[] = $agent;
            }
        }

        $excluded = array();
        $excludedOption = PYS()->getOption( 'exclude_blocked_robots' );
        if ( is_array( $excludedOption ) ) {
            foreach ( $excludedOption as $robot ) {
                if ( ! is_scalar( $robot ) ) {
                    continue;
                }
                $robot = strtolower( trim( (string) $robot ) );
                if ( $robot !== '' ) {
                    $excluded[] = $robot;
                }
            }
        }

        $options = array(
            'enabled'  => (bool) PYS()->getOption( 'block_robot_enabled' ),
            'agents'   => array_values( array_unique( $agents ) ),
            'excluded' => array_values( array_unique( $excluded ) ),
            'webdriver' => true,
        );

        $filtered = apply_filters( 'pys_js_bot_detection_options', $options );
        if ( ! is_array( $filtered ) ) {
            $filtered = $options;
        }

        $filtered['enabled']   = ! empty( $filtered['enabled'] );
        $filtered['webdriver'] = ! array_key_exists( 'webdriver', $filtered ) || (bool) $filtered['webdriver'];
        foreach ( array( 'agents', 'excluded' ) as $key ) {
            $filtered[ $key ] = ( isset( $filtered[ $key ] ) && is_array( $filtered[ $key ] ) ) ? array_values( $filtered[ $key ] ) : array();
        }

        return $filtered;
    }

    /**
     * Crawler check that follows "Disable the plugin for known web crawlers".
     * Gates the pixel output, sessions and the browser side.
     *
     * @return bool
     */
    function is_user_agent_bot(){
        if (!PYS()->getOption('block_robot_enabled')) {
            return false;
        }
        return $this->is_crawler_user_agent();
    }

    /**
     * Crawler check by user agent, regardless of block_robot_enabled.
     * Agents from "exclude_blocked_robots" are not crawlers here.
     *
     * @return bool
     */
    public function is_crawler_user_agent() {
        static $cache = array();

        $userAgent = ! empty( $_SERVER['HTTP_USER_AGENT'] ) ? strtolower( (string) $_SERVER['HTTP_USER_AGENT'] ) : '';
        if ( isset( $cache[ $userAgent ] ) ) {
            return $cache[ $userAgent ];
        }

        $result = false;
        $excluded = false;
        if ( $userAgent !== '' ) {
            $excludedRobots = (array) PYS()->getOption( 'exclude_blocked_robots' );
            foreach ( $excludedRobots as $robot ) {
                if ( is_scalar( $robot ) && trim( (string) $robot ) !== '' && stripos( $userAgent, strtolower( trim( (string) $robot ) ) ) !== false ) {
                    $excluded = true;
                    break;
                }
            }

            if ( ! $excluded ) {
                foreach ( $this->get_bot_user_agents() as $row ) {
                    if ( stripos( $userAgent, strtolower( $row ) ) !== false ) {
                        $result = true;
                        break;
                    }
                }
            }
        }

        if ( ! $result && ! $excluded ) {
            $result = $this->crawlerDetect->isCrawler();
        }

        $cache[ $userAgent ] = $result;
        return $result;
    }

    /**
     * @param bool $skip
     * @return bool
     */
    public function skipServerEventsForCrawler( $skip ) {
        return $skip || $this->is_crawler_user_agent();
    }

    /**
     * Whether server-side events must be skipped for this request's visitor.
     * Crawlers never get server events, whatever block_robot_enabled says.
     *
     * @param \WP_REST_Request|null $request REST request, when there is one.
     * @return bool
     */
    public function skip_server_events_for_bot( $request = null ) {
        /**
         * Filters whether server events are skipped for a crawler.
         * Return PYS()->is_user_agent_bot() to tie it to the setting again.
         *
         * @param bool                  $skip    True for a crawler user agent.
         * @param \WP_REST_Request|null $request REST request or null.
         */
        return (bool) apply_filters( 'pys_rest_skip_bot_events', $this->is_crawler_user_agent(), $request );
    }

    public function ajaxGetGdprFiltersValues() {

            wp_send_json_success( array(
                'all_disabled_by_api'       => apply_filters( 'pys_disable_by_gdpr', false ),
                'facebook_disabled_by_api'  => apply_filters( 'pys_disable_facebook_by_gdpr', false ),
                'analytics_disabled_by_api' => apply_filters( 'pys_disable_analytics_by_gdpr', false ),
                'pinterest_disabled_by_api' => apply_filters( 'pys_disable_pinterest_by_gdpr', false ),
                'bing_disabled_by_api' => apply_filters( 'pys_disable_bing_by_gdpr', false ),
                'openai_disabled_by_api' => apply_filters( 'pys_disable_openai_by_gdpr', false ),
                'reddit_disabled_by_api' => apply_filters( 'pys_disable_reddit_by_gdpr', false ),
                'identity_disabled_by_api' => apply_filters( 'pys_disable_identity_by_gdpr', false ),
                'externalID_disabled_by_api' => apply_filters( 'pys_disable_externalID_by_gdpr', false ),
                'disabled_all_cookie'       => apply_filters( 'pys_disable_all_cookie', false ),
                'disabled_start_session_cookie' => apply_filters( 'pys_disabled_start_session_cookie', false ),
                'disabled_advanced_form_data_cookie' => pys_advanced_form_data_cookie_disabled(),
                'disabled_landing_page_cookie'  => apply_filters( 'pys_disable_landing_page_cookie', false ),
                'disabled_first_visit_cookie'  => apply_filters( 'pys_disable_first_visit_cookie', false ),
                'disabled_trafficsource_cookie' => apply_filters( 'pys_disable_trafficsource_cookie', false ),
                'disabled_utmTerms_cookie' => apply_filters( 'pys_disable_utmTerms_cookie', false ),
                'disabled_utmId_cookie' => apply_filters( 'pys_disable_utmId_cookie', false ),
            ) );

    }

	public function getEventsManager() {
		return $this->eventsManager;
	}

    public function adminMenu() {
        global $submenu;

        $main_page_hook = add_menu_page( 'PixelYourSite', 'PixelYourSite', 'manage_pys', 'pixelyoursite',
            array( $this, 'adminPageMain' ), PYS_FREE_URL . '/dist/images/favicon.png' );

        if ( ! current_user_can( 'manage_pys_data_export' ) ) {
            add_action( 'load-' . $main_page_hook, array( $this, 'sendLogsDeniedStatus' ) );
        }
        add_submenu_page( 'pixelyoursite', 'Global Settings', 'Global Settings',
            'manage_pys', 'pixelyoursite_settings', array( $this, 'adminSinglePage' ) );
        add_submenu_page('pixelyoursite',__('Queue Settings PRO', 'pys'),__('Queue Settings PRO', 'pys'),
            'manage_options','pixelyoursite_queue_settings',array($this, 'adminSinglePage'),3);
        $addons = $this->registeredPlugins;

        if ( $addons['head_footer'] ) {
            unset( $addons['head_footer'] );
        }

        // display Licenses menu item only when at lest one addon is active
        if ( count( $addons ) ) {
            add_submenu_page( 'pixelyoursite', 'Licenses', 'Licenses',
                'manage_pys', 'pixelyoursite_licenses', array( $this, 'adminSinglePage' ) );
        }

        if(isWooCommerceActive()) {
            add_submenu_page( 'pixelyoursite', 'WooCommerce Reports', 'WooCommerce Reports',
                'manage_pys', 'pixelyoursite_woo_reports', array( $this, 'wooReport' ) );
        }
        if(isEddActive()) {
            add_submenu_page( 'pixelyoursite', 'EDD Reports', 'EDD Reports',
                'manage_pys', 'pixelyoursite_edd_reports', array( $this, 'eddReport' ) ,9);
        }

        add_submenu_page( 'pixelyoursite', 'UTM Builder', 'UTM Builder',
            'manage_pys', 'pixelyoursite_utm', array( $this, 'adminSinglePage' ) );

        add_submenu_page( 'pixelyoursite', 'System Report', 'System Report',
            'manage_pys', 'pixelyoursite_report', array( $this, 'adminSinglePage' ) );

        // core admin pages
        $this->adminPagesSlugs = array(
            'pixelyoursite',
            'pixelyoursite_settings',
            'pixelyoursite_queue_settings',
            'pixelyoursite_licenses',
            'pixelyoursite_report',
            'pixelyoursite_woo_reports',
            'pixelyoursite_edd_reports',
            'pixelyoursite_utm',
        );

        // rename first submenu item
        if ( isset( $submenu['pixelyoursite'] ) ) {
            $submenu['pixelyoursite'][0][0] = 'Dashboard';
        }

	    $this->adminSaveSettings();

    }

    /**
     * Register an extra admin page slug so its PYS styles/scripts load and the
     * single-page wrapper dispatches it. Called after adminMenu() sets the core
     * list (e.g. by the MCP AdminPage on admin_menu priority 20). Mirrors Pro.
     * Register an extra admin page slug so its styles/scripts load (used by the
     * Site Profile export/import page).
     * @param string $slug Admin page slug (the `?page=` value).
     * @return void
     */
    public function addAdminPageSlug( $slug ) {
        if ( ! in_array( $slug, $this->adminPagesSlugs ) ) {
            $this->adminPagesSlugs[] = $slug;
        }
    }

    public function adminEnqueueScripts() {
        if ( ! wp_style_is( 'pys_notice') ) {
            wp_enqueue_style( 'pys_notice', PYS_FREE_URL . '/dist/styles/notice.min.css', array(), PYS_FREE_VERSION );
        }
        if ( in_array( getCurrentAdminPage(), $this->adminPagesSlugs ) ) {


            wp_register_style( 'select2_css', PYS_FREE_URL . '/dist/styles/select2.min.css' );
            wp_enqueue_script( 'select2_js', PYS_FREE_URL . '/dist/scripts/select2.min.js',
                array( 'jquery' ) );
            wp_enqueue_style( 'font-awesome', 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/4.7.0/css/font-awesome.min.css', array(), '4.7.0' );

            wp_enqueue_script( 'popper', PYS_FREE_URL . '/dist/scripts/popper.min.js', 'jquery' );
            wp_enqueue_script( 'tippy', PYS_FREE_URL . '/dist/scripts/tippy.min.js', 'jquery' );
	        wp_enqueue_script( 'bootstrap', PYS_FREE_URL . '/dist/scripts/bootstrap.min.js', 'jquery',
		        'popper' );

            wp_enqueue_style( 'pys_css', PYS_FREE_URL . '/dist/styles/admin.min.css', array( 'select2_css' ), PYS_FREE_VERSION );

            /*
             * We ship Font Awesome 4. When another plugin loads Font Awesome 5/6
             * in wp-admin (e.g. Addify's all.min.css), its `.fa` rule overrides
             * our `font-family` and FA4-only glyphs such as `fa-trash-o` render
             * wrong or blank. Force our icons back to the FA4 face, scoped to the
             * PYS admin wrapper (#pys) so we win the cascade whatever the load order.
             */
            wp_add_inline_style( 'pys_css', '#pys .fa{font-family:"FontAwesome" !important;font-weight:normal !important;font-style:normal !important;}' );

            wp_enqueue_script( 'pys_js', PYS_FREE_URL . '/dist/scripts/admin.js', array( 'jquery', 'select2_js', 'popper', 'tippy',
                                                                                 'bootstrap' ), PYS_FREE_VERSION );
            // Lets admin.js detect and store the site's cookie domain once.
            wp_localize_script( 'pys_js', 'pysCookieDomainDetect', pys_cookie_domain_detect_data() );

            if( (isset($_GET['page']) && $_GET['page'] == "pixelyoursite" && isset($_GET['tab']) && ($_GET['tab'] == 'events')) ||
                ( isset($_GET['page']) && (( $_GET['page'] == "pixelyoursite_woo_reports" ) || $_GET['page'] == "pixelyoursite_edd_reports" )) ||
                ( isset($_GET['page']) && (( $_GET['page'] == "pixelyoursite_mcp" ) || $_GET['page'] == "pixelyoursite_mcp_log" )) ||
                ( isset($_GET['page']) && $_GET['page'] == "pixelyoursite_import_export" )
            ) {
                wp_enqueue_style( 'pys_confirm_style', PYS_FREE_URL . '/dist/scripts/confirm/jquery-confirm.min.css', array(  ), PYS_FREE_VERSION );
                wp_enqueue_style( 'pys_confirm_style_theme', PYS_FREE_URL . '/dist/scripts/confirm/bs3.css', array(  ), PYS_FREE_VERSION );
                wp_enqueue_script( 'pys_confirm_script', PYS_FREE_URL . '/dist/scripts/confirm/jquery-confirm.min.js', array( 'pys_js' ), PYS_FREE_VERSION );
                wp_enqueue_script( 'pys_custom_confirm_script', PYS_FREE_URL . '/dist/scripts/confirm/custom-confirm.js', array( 'pys_js' ), PYS_FREE_VERSION );
            }

        }

    }

    public function adminPageMain() {
        $this->adminResetSettings();
        include 'views/html-wrapper-main.php';
    }

	public function adminPageReport() {
		include 'views/html-report.php';
	}

    public function wooReport() {
        include 'views/html-report-woo.php';
    }
    public function eddReport() {
        include 'views/html-report-edd.php';
    }

	public function adminPageLicenses() {

        $this->adminUpdateLicense();

        /** @var Plugin|Settings $plugin */
        foreach ( $this->registeredPlugins as $plugin ) {
            if ( $plugin->getSlug() !== 'head_footer' ) {
                $plugin->adminUpdateLicense();
            }
        }

		include 'views/html-licenses.php';
	}
    public function settingsTemplate() {
        include 'views/html-main-settings.php';
    }


    /**
     * Should the update checker be registered for the current request?
     *
     * Front-end page views are skipped on purpose: nothing there reads the
     * update_plugins transient, and building the updater may trigger a
     * blocking request to our licensing API on a visitor's page load.
     *
     * @return bool
     */
    private function shouldCheckPluginUpdates() {

        // wp-admin, including admin-ajax.php
        if ( is_admin() ) {
            return true;
        }

        // WordPress background auto-updates (wp_doing_cron() is WP 4.8+)
        if ( function_exists( 'wp_doing_cron' ) ) {
            if ( wp_doing_cron() ) {
                return true;
            }
        } elseif ( defined( 'DOING_CRON' ) && DOING_CRON ) {
            return true;
        }

        // "wp plugin list", "wp plugin update", etc.
        if ( defined( 'WP_CLI' ) && WP_CLI ) {
            return true;
        }

        // REST API. The query var is what rest_api_loaded() itself goes by,
        // REST_REQUEST is not defined yet when we are called on 'parse_request'.
        $rest_route = isset( $GLOBALS['wp'] ) && ! empty( $GLOBALS['wp']->query_vars['rest_route'] )
            ? (string) $GLOBALS['wp']->query_vars['rest_route']
            : '';

        if ( $rest_route !== '' ) {
            // Our own routes (pys/v1, pys-facebook/v1, ...) are requested on visitors'
            // page views, and nobody reads the list of updates through them.
            return ! preg_match( '#^/?pys[/-]#i', $rest_route );
        }

        return defined( 'REST_REQUEST' ) && REST_REQUEST;

    }

    public function updatePlugin() {

        // hooked more than once, see the constructor
        if ( $this->updateCheckersRegistered || ! $this->shouldCheckPluginUpdates() ) {
            return;
        }

        $this->updateCheckersRegistered = true;

        foreach ( $this->registeredPlugins as $slug => $plugin ) {
        
            if ( $slug == 'head_footer' ) {
                continue;
            }
        
            updatePlugin( $plugin );
        
        }
        
    }

	public function adminSecurityCheck() {
  
		// verify user access
		if ( ! current_user_can( 'manage_pys' ) ) {
			return false;
		}

		// nonce filed and PYS data are required request
		if ( ! isset( $_REQUEST['_wpnonce'] ) || ! isset( $_REQUEST['pys'] ) ) {
			return false;
		}

		return true;

	}
    
    public function adminProcessRequest() {
        $this->adminUpdateCustomEvents();
        $this->adminEnableGdprAjax();
    }
    
	private function adminUpdateCustomEvents() {

		if ( ! $this->adminSecurityCheck() ) {
			return;
		}

		/**
		 * Single Custom Event Actions
		 */
		if ( isset( $_REQUEST['pys']['event'] ) && isset( $_REQUEST['action'] ) ) {

			$nonce   = isset( $_REQUEST['_wpnonce'] ) ? $_REQUEST['_wpnonce'] : null;
			$action  = $_REQUEST['action'];
			if(isset( $_REQUEST['pys']['event']['post_id'] )) {
                $post_id =  sanitize_key($_REQUEST['pys']['event']['post_id']) ;
            } else {
                $post_id = false;
            }


			if ( $action == 'update' && wp_verify_nonce( $nonce, 'pys_update_event' ) ) {
                $pys_event = $_REQUEST['pys']['event'];
				if ( $post_id ) {
					$event = CustomEventFactory::getById( $post_id );
					$event->update( $pys_event );
				} else {
				    if(isset( $pys_event) && is_array($pys_event)) {
                        $event = CustomEventFactory::create( $pys_event );
                    } else {
                        $event = CustomEventFactory::create( [] );
                    }
				}

                purgeCache();

			} elseif ( $action == 'enable' && $post_id && wp_verify_nonce( $nonce, 'pys_enable_event' ) ) {

				$event = CustomEventFactory::getById( $post_id );
				$event->enable();

			} elseif ( $action == 'disable' && $post_id && wp_verify_nonce( $nonce, 'pys_disable_event' ) ) {

				$event = CustomEventFactory::getById( $post_id );
				$event->disable();

			} elseif ( $action == 'remove' && $post_id && wp_verify_nonce( $nonce, 'pys_remove_event' ) ) {

				CustomEventFactory::remove( $post_id );

			}

			purgeCache();

			// redirect to events tab
			wp_safe_redirect( buildAdminUrl( 'pixelyoursite', 'events' ) );
			exit;

		}

		/**
		 * Bulk Custom Events Actions
		 */
		if ( isset( $_REQUEST['pys']['bulk_event_action'], $_REQUEST['pys']['selected_events'] )
		     && isset( $_REQUEST['pys']['bulk_event_action_nonce'] )
		     && wp_verify_nonce( $_REQUEST['pys']['bulk_event_action_nonce'], 'bulk_event_action' )
		     && is_array( $_REQUEST['pys']['selected_events'] ) ) {

			foreach ( $_REQUEST['pys']['selected_events'] as $event_id ) {

				$event_id = (int) $event_id;

				switch ( $_REQUEST['pys']['bulk_event_action'] ) {
					case 'enable':
						$event = CustomEventFactory::getById( $event_id );
						$event->enable();
						break;

					case 'disable':
						$event = CustomEventFactory::getById( $event_id );
						$event->disable();
						break;

					case 'clone':
						CustomEventFactory::makeClone( $event_id );
						break;

					case 'delete':
						CustomEventFactory::remove( $event_id );
						break;
				}

			}

			purgeCache();

			// redirect to events tab
			wp_safe_redirect( buildAdminUrl( 'pixelyoursite', 'events' ) );
			exit;

		}

	}

    public function sendLogsDeniedStatus() {
        if ( 'logs' === getCurrentAdminTab() ) {
            status_header( 403 );
        }
    }

    /**
     * Only site administrators may change who can use the plugin.
     *
     * @return bool
     */
    public function canEditPermissions() {
        return current_user_can( 'manage_options' );
    }

    /**
     * Sanitize the general plugin access list.
     *
     * @param mixed $value Submitted field value.
     *
     * @return array
     */
    public function sanitizeAdminPermissionsField( $value ) {

        if ( ! $this->canEditPermissions() ) {
            return (array) $this->getOption( 'admin_permissions', array( 'administrator' ) );
        }

        $value = is_array( $value ) ? $value : array();

        // "administrator" always should be allowed
        if ( ! in_array( 'administrator', $value ) ) {
            $value[] = 'administrator';
        }

        manageAdminPermissions();

        return $this->sanitize_multi_select_field( $value );

    }

    /**
     * @param mixed $value Submitted field value.
     *
     * @return array
     */
    public function sanitizeReportsPermissionsField( $value ) {
        return $this->sanitizeScopedPermissionsField( 'woo_edd_reports_permissions', $value );
    }

    /**
     * @param mixed $value Submitted field value.
     *
     * @return array
     */
    public function sanitizeExportPermissionsField( $value ) {
        return $this->sanitizeScopedPermissionsField( 'woo_edd_export_permissions', $value );
    }

    /**
     * Sanitize a role list that narrows general plugin access, keeping it
     * within the roles allowed by "admin_permissions".
     *
     * @param string $key   Option key.
     * @param mixed  $value Submitted field value.
     *
     * @return array
     */
    private function sanitizeScopedPermissionsField( $key, $value ) {

        if ( ! $this->canEditPermissions() ) {
            return (array) $this->getOption( $key, array( 'administrator' ) );
        }

        $value = is_array( $value ) ? $value : array();
        $value = array_intersect( $value, $this->getSubmittedAdminPermissions() );

        // "administrator" always should be allowed
        if ( ! in_array( 'administrator', $value ) ) {
            $value[] = 'administrator';
        }

        manageAdminPermissions();

        return $this->sanitize_multi_select_field( array_values( $value ) );

    }

    /**
     * Roles holding general plugin access for the current request; the
     * submitted value wins because the stored one is still the previous value.
     *
     * @return array
     */
    private function getSubmittedAdminPermissions() {

        if ( isset( $_POST['pys']['core']['admin_permissions'] ) && is_array( $_POST['pys']['core']['admin_permissions'] ) ) {
            $permissions = array_map( 'sanitize_text_field', wp_unslash( $_POST['pys']['core']['admin_permissions'] ) );
        } else {
            $permissions = (array) $this->getOption( 'admin_permissions', array( 'administrator' ) );
        }

        // the field posts an empty hidden value
        $permissions = array_filter( $permissions );

        if ( ! in_array( 'administrator', $permissions ) ) {
            $permissions[] = 'administrator';
        }

        return $permissions;
    }

    private function adminSaveSettings() {

    	if ( ! $this->adminSecurityCheck() ) {
    		return;
	    }

        if ( wp_verify_nonce( $_REQUEST['_wpnonce'], 'pys_save_settings' ) ) {

            if(isset( $_POST['pys']['core'] ) && is_array($_POST['pys']['core'])) {
                $core_options = $_POST['pys']['core'];
            } else {
                $core_options =  array();
            }


    
            $gdpr_ajax_enabled = isset( $core_options['gdpr_ajax_enabled'] )
                ? $core_options['gdpr_ajax_enabled']        // value from form data
                : $this->getOption( 'gdpr_ajax_enabled' );    // previous value
    
            // allow 3rd party plugins to by-pass option value
            $core_options['gdpr_ajax_enabled'] = apply_filters( 'pys_gdpr_ajax_enabled', $gdpr_ajax_enabled );

	        if ( pys_cog_source_is_available() ) {

		        if (isset($core_options['woo_purchase_value_option'])) {
                    $core_options = $this->updateDefaultNoCogOption($core_options,'woo_purchase_value_option','woo_purchase_value_cog');
                }
                if (isset($core_options['woo_view_content_value_option'])) {
                    $core_options = $this->updateDefaultNoCogOption($core_options,'woo_view_content_value_option','woo_content_value_cog');
                }
                if (isset($core_options['woo_add_to_cart_value_option'])) {
                    $core_options = $this->updateDefaultNoCogOption($core_options,'woo_add_to_cart_value_option','woo_add_to_cart_value_cog');
                }
                if (isset($core_options['woo_initiate_checkout_value_option'])) {
                    $core_options = $this->updateDefaultNoCogOption($core_options,'woo_initiate_checkout_value_option','woo_initiate_checkout_value_cog');
                }
	        }

            // update core options
            $this->updateOptions( $core_options );

        	$objects = array_merge( $this->registeredPixels, $this->registeredPlugins );

        	// update plugins and pixels options
	        foreach ( $objects as $obj ) {
	        	/** @var Plugin|Pixel|Settings $obj */
                if($obj->getSlug() === 'head_footer' && (!current_user_can('manage_pys') || !current_user_can('unfiltered_html'))){
                    continue;
                }
		        $obj->updateOptions();
	        }
            GATags()->updateOptions();
	        purgeCache();
            if ( class_exists( 'PixelYourSite\FeedIdCheck' ) ) {
                FeedIdCheck::refreshState();
            }
            PurchaseReportCache::onSettingsSaved();

        }

    }

    private function updateDefaultNoCogOption($core_options,$optionName,$defaultOptionName) {
        $val = $core_options[$optionName];
        $currentVal = $this->getOption($optionName);
        if($val != 'cog') {
            $core_options[$defaultOptionName] = $val;
        } elseif ( $currentVal != 'cog' ) {
            $core_options[$defaultOptionName] = $currentVal;
        }
        return $core_options;
    }

    private function adminResetSettings() {

	    if ( ! $this->adminSecurityCheck() ) {
		    return;
	    }

	    if ( wp_verify_nonce( $_REQUEST['_wpnonce'], 'pys_save_settings' ) && isset( $_REQUEST['pys']['reset_settings'] ) ) {
	    	
		    if ( isPinterestActive() ) {

			    $old_options = array(
				    'license_key'     => Pinterest()->getOption( 'license_key' ),
				    'license_status'  => Pinterest()->getOption( 'license_status' ),
				    'license_expires' => Pinterest()->getOption( 'license_expires' ),
				    'pixel_id'        => Pinterest()->getOption( 'pixel_id' ),
			    );

			    Pinterest()->resetToDefaults();
			    Pinterest()->updateOptions( $old_options );

		    }

		    if ( isRedditActive() ) {
			    $old_options = array(
				    'license_key'     => Reddit()->getOption( 'license_key' ),
				    'license_status'  => Reddit()->getOption( 'license_status' ),
				    'license_expires' => Reddit()->getOption( 'license_expires' ),
				    'pixel_id'        => Reddit()->getPixelIDs(),
			    );

			    Reddit()->resetToDefaults();
			    Reddit()->updateOptions( $old_options );
		    }
		    
		    PYS()->resetToDefaults();
		    Facebook()->resetToDefaults();
		    GA()->resetToDefaults();
		    
		    // do redirect
		    wp_safe_redirect( buildAdminUrl( 'pixelyoursite' ) );
		    exit;

	    }

    }
    
    private function adminEnableGdprAjax() {
        
        if ( ! $this->adminSecurityCheck() ) {
            return;
        }
	    // Verify nonce specifically for GDPR AJAX action
	    if ( ! wp_verify_nonce( $_REQUEST['_wpnonce'], 'pys_enable_gdpr_ajax' ) ) {
		    return;
	    }
        if ( isset( $_REQUEST['pys']['enable_gdpr_ajax'] ) ) {
            $this->updateOptions( array(
                'gdpr_ajax_enabled' => true,
                'gdpr_cookie_law_info_integration_enabled' => true,
                'consent_magic_integration_enabled' => true,
            ) );
            
            add_action( 'admin_notices', 'PixelYourSite\adminGdprAjaxEnabledNotice' );
            purgeCache();
        }
        
    }

    function restoreSettingsAfterCog() {

        // The add-on is still active while its deactivation hook runs (and
        // isPixelCogActive() is cached), so decide from the source setting.
        if ( ! pys_cog_restore_needed_after_addon_deactivation( pys_cog_get_source(), pys_cog_wc_is_ready() ) ) {
            return;
        }

        $params = array();
        $oldPurchase = $this->getOption("woo_purchase_value_cog");
        $oldContent = $this->getOption("woo_content_value_cog");
        $oldAddCart = $this->getOption("woo_add_to_cart_value_cog");
        $oldInitCheckout = $this->getOption("woo_initiate_checkout_value_cog");

        if($this->getOption('woo_purchase_value_option') == 'cog') {
            if(!empty($oldPurchase)) $params['woo_purchase_value_option'] = $oldPurchase;
            else $params['woo_purchase_value_option'] = "price";
        }
        if($this->getOption('woo_view_content_value_option') == 'cog') {
            if(!empty($oldContent)) $params['woo_view_content_value_option'] = $oldContent;
            else $params['woo_view_content_value_option'] = "price";
        }
        if($this->getOption('woo_add_to_cart_value_option') == 'cog') {
            if(!empty($oldAddCart)) $params['woo_add_to_cart_value_option'] = $oldAddCart;
            else $params['woo_add_to_cart_value_option'] = "price";
        }
        if($this->getOption('woo_initiate_checkout_value_option') == 'cog') {
            if(!empty($oldInitCheckout)) $params['woo_initiate_checkout_value_option'] = $oldInitCheckout;
            else $params['woo_initiate_checkout_value_option'] = "price";
        }

        $params['woo_purchase_value_cog'] = '';
        $params['woo_content_value_cog'] = '';
        $params['woo_add_to_cart_value_cog'] = '';
        $params['woo_initiate_checkout_value_cog'] = '';

        $this->updateOptions($params);
    }

    public function getLog() {
        return $this->logger;
    }

    function woo_is_order_received_page() {
        if ( ! isWooCommerceActive() ) {
            return false;
        }

        if(is_order_received_page()) return true;
        global $post;
        $ids = PYS()->getOption("woo_checkout_page_ids");
        if(!empty($ids)) {
            if($post && in_array($post->ID,$ids)) {
                return true;
            }
        }
        if (did_action( 'elementor/loaded' )) {
            if ($post) {
                $elementor_page_id = get_option('elementor_woocommerce_purchase_summary_page_id');
                if ($elementor_page_id == $post->ID) return true;
            }
        }

        if(is_wc_endpoint_url( 'order-received')){
            return true;
        }

        return false;
    }
	public function isCachePreload() {
		if(!empty($_SERVER['HTTP_USER_AGENT'])){
			$options = array('WP Rocket/Preload', 'WP-Rocket-Preload', 'WP Rocket/Homepage_Preload', 'lscache_runner', 'LiteSpeed Cache', 'LiteSpeed-Cache');
			foreach($options as $row) {
				if (stripos(strtolower($_SERVER['HTTP_USER_AGENT']), strtolower($row)) !== false) {
					return true;
				}
			}
		}
		return false;
	}

    /**
     * @param $order_id
     * @param $posted_data
     * @param \WC_Order $order
     * @throws \JsonException
     */
	/**
	 * Remember an order created by the current visitor.
	 *
	 * Lets the purchase event fire for gateways and funnel plugins that return
	 * the buyer without the order key, without opening the order-received page
	 * up to order-ID enumeration.
	 *
	 * @param int|\WC_Order $order Order ID or order object, depending on the hook.
	 */
	public function woo_remember_session_order( $order ) {

		if ( is_admin() && ! wp_doing_ajax() ) {
			return; // orders created in wp-admin belong to a shop manager, not to a visitor
		}

		if ( $order instanceof \WC_Order ) {
			$order_id = $order->get_id();
		} else {
			$order_id = absint( $order );
		}

		pysWooRecordSessionOrder( $order_id );

	}

	public function woo_checkout_process( $order_id, $posted_data, $order ) {
		if ( !pys_advanced_form_data_cookie_disabled() ) {
			$first_name = $order->get_billing_first_name();
			$last_name = $order->get_billing_last_name();
			$email = $order->get_billing_email();
			$phone = $order->get_billing_phone();
			$phone = preg_replace( '/[^0-9.]+/', '', $phone );

			$user_persistence_data = get_persistence_user_data( $email, $first_name, $last_name, $phone );
			$userData = array(
				'first_name' => $user_persistence_data[ 'fn' ],
				'last_name'  => $user_persistence_data[ 'ln' ],
				'email'      => $user_persistence_data[ 'em' ],
				'phone'      => $user_persistence_data[ 'tel' ]
			);

			pys_set_advanced_form_data_cookie( $userData );
		}
	}

	function edd_recurring_payment( $payment_id ) {
		EnrichOrder()->edd_save_subscription_meta( $payment_id );
	}
    /**
     * The cookie domain for this request.
     *
     * @deprecated Use pys_cookie_domain(). Kept as a thin alias because this
     *             method is public and may be called from add-ons or site code.
     *
     * It used to build a parent domain from the last two host labels, which
     * yields a public suffix on hosts like shop.example.co.uk (".co.uk"), and
     * browsers reject those — so PHP's write was dropped while our JS wrote at
     * a different scope. It also ignored track_cookie_for_subdomains.
     *
     * @return string Domain to pass to setcookie(), '' for host-only.
     */
    public function get_wp_cookie_domain() {
        return pys_cookie_domain();
    }
	/**
	 * Keep the order's id on the account, but only when it is the browser's own:
	 * it must equal this request's pbid cookie. Without a cookie the order holds
	 * the server's no-cookie fallback key, which is shared and names nobody.
	 */
	private function appendCheckoutExternalId( $user_id, $external_id ) {
		if ( empty( $_COOKIE['pbid'] ) || '' === (string) $external_id ) {
			return;
		}

		$cookie = sanitize_text_field( wp_unslash( $_COOKIE['pbid'] ) );

		if ( '' !== $cookie && $cookie === (string) $external_id ) {
			pys_append_user_external_id( $user_id, $external_id );
		}
	}

	public function saveExternalIDInOrder($order_param) {
		// Determine whether the WC_Order object or order ID is passed
		if ( $order_param instanceof WC_Order ) {
			// If the order object is transferred
			$order = $order_param;
		} else {
			// If order_id is passed
			$order = wc_get_order( $order_param );
		}
		if (!$order && empty($order_param)) return;

		$external_id = PYS()->get_pbid();

		if (isWooCommerceVersionGte('3.0.0') && !empty($order)) {
			// WooCommerce >= 3.0
			$order->update_meta_data("external_id", $external_id);
			$this->appendCheckoutExternalId( $order->get_user_id(), $external_id );
			$order->save();
		} elseif ( ! empty( $order_param ) ) {
			// WooCommerce < 3.0
			update_post_meta($order_param, 'external_id', $external_id);
		}

	}

    public function saveExternalIDInEddOrder($payment_id, $payment_data) {
        if ( ! pys_edd_order_snapshot_allowed( $payment_id ) ) {
            return;
        }

        $external_id = PYS()->get_pbid();

        if ( ! empty( $external_id ) ) {
            edd_update_payment_meta( $payment_id, 'external_id', $external_id );

            $payment_user = (int) edd_get_payment_user_id( $payment_id );
            $this->appendCheckoutExternalId( $payment_user, $external_id );
        }
    }
}

/**
 * @return PYS
 */
function PYS() {
    return PYS::instance();
}