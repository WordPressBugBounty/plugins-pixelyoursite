<?php

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * Facebook REST API handler
 */
class Facebook_REST_API {

    /**
     * Register REST API routes
     */
    public function register_routes() {
        add_action( 'rest_api_init', array( $this, 'register_rest_routes' ) );
    }

    /**
     * Register REST API routes
     */
    public function register_rest_routes() {
        register_rest_route( 'pys-facebook/v1', '/event', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_facebook_event' ),
            'permission_callback' => array( $this, 'check_permission' ),
            'args'                => $this->get_event_args(),
        ) );
    }

    /**
     * Handle Facebook event
     */
    public function handle_facebook_event( $request ) {
        if ( ! pys_server_event_has_consent( 'facebook', (string) $request->get_param( 'event' ) ) ) {
            return new \WP_REST_Response(
                array(
                    'success' => false,
                    'reason'  => 'no_consent',
                ),
                200
            );
        }

        $singleEvent = $this->prepare_event( $request );

        // Authentication and the send both run inside the task: the user is needed
        // while the payload is built in sendEventsNow(), and it may run after the
        // response (see pys_run_after_rest_response()).
        $send = function () use ( $singleEvent ) {
            $authenticated = false;
            try {
                $authenticated = $this->authenticateVisitor();
                $this->send_prepared( array( $singleEvent ) );
            } catch ( \Throwable $e ) {
                PYS()->getLog()->error( 'Facebook REST event send failed', $e );
            } finally {
                if ( $authenticated ) {
                    // Back to the state this request had before us: anonymous.
                    wp_set_current_user( 0 );
                }
            }
        };

        $this->before_deferral( $request );
        pys_run_after_rest_response( $send );

        return new \WP_REST_Response( array( 'success' => true ), 200 );
    }

    /**
     * Whether events for this platform are sent at all.
     *
     * @return bool
     */
    public function is_enabled() {
        return Facebook()->enabled() && Facebook()->isServerApiEnabled();
    }

    /**
     * The route's event, parsed and built; nothing is sent.
     *
     * @param \WP_REST_Request $request
     * @return SingleEvent
     */
    public function prepare_event( $request ) {
        $event = $request->get_param( 'event' );
        $event_source_url = $request->get_param( 'event_source_url' );

        if ( empty( $event_source_url ) ) {
            $referer = $request->get_header( 'referer' );
            if ( ! empty( $referer ) ) {
                $event_source_url = esc_url_raw( $referer );
            }
        }

        if ( 'hCR' === $event ) {
            $event = 'CompleteRegistration';
        }

        $singleEvent = $this->data_to_single_event(
            $event,
            $request->get_param( 'data' ),
            $request->get_param( 'eventID' ),
            $request->get_param( 'ids' ),
            $request->get_param( 'woo_order' ),
            $request->get_param( 'edd_order' ),
            $request->get_param( 'referrer_url' ),
            $event_source_url,
            sanitize_key( (string) $request->get_param( 'event_slug' ) )
        );

        // Meta "Sensitive Data", "Don't track search pages": an event sent from a
        // search page is dropped in send_prepared(); order events always go.
        $order_event = ! empty( $request->get_param( 'woo_order' ) ) || ! empty( $request->get_param( 'edd_order' ) );
        if ( SensitiveData::restEventFromSearchPage( (string) $event_source_url, $order_event ) ) {
            $singleEvent->addPayload( array( 'sensitive_search_page' => true ) );
        }

        return $singleEvent;
    }

    /**
     * There is no queue: events are sent after the response.
     *
     * @return bool
     */
    public function uses_queue() {
        return false;
    }

    /**
     * Headers are already sent at shutdown, so _fbp/_fbc can only be set now;
     * the send then finds them in the statics. The send path returns early for
     * an event without an ID (mapEventToServerEvent), so nothing is minted for it.
     *
     * @param \WP_REST_Request $request
     * @return void
     */
    public function before_deferral( $request ) {
        if ( $request->get_param( 'eventID' ) ) {
            $this->mintCookiesBeforeDeferral(
                $request->get_param( 'data' ),
                $request->get_param( 'woo_order' ),
                $request->get_param( 'edd_order' )
            );
        }
    }

    /**
     * Send the prepared events.
     *
     * @param SingleEvent[] $events
     * @return void
     */
    public function send_prepared( array $events ) {
        $events = array_values( array_filter( $events, function ( $event ) {
            return ! ( $event instanceof SingleEvent && $event->getPayloadValue( 'sensitive_search_page' ) );
        } ) );
        if ( empty( $events ) ) {
            return;
        }
        FacebookServer()->sendEventsNow( $events );
    }

    /**
     * The cookie step of ServerEventHelper::mapEventToServerEvent(), run while
     * the response headers can still be sent. The deferred send runs at
     * shutdown, when they are gone: _fbp/_fbc would no longer be minted. After
     * this the statics are set, so the send does not mint a second time.
     */
    private function mintCookiesBeforeDeferral( $params, $woo_order, $edd_order ) {
        $order = null;
        if ( $woo_order && isWooCommerceActive() ) {
            $order = \wc_get_order( $woo_order ) ?: null;
        }
        $order_bound = $order || ! empty( $edd_order );

        $signal_order = $order;
        if ( ! $signal_order && $edd_order && isEddActive() ) {
            $signal_order = pys_edd_order_signal_source( $edd_order );
        }
        $signals = pys_event_client_signals(
            $signal_order,
            pys_client_ip_for_capi(),
            ! empty( $_SERVER['HTTP_USER_AGENT'] ) ? $_SERVER['HTTP_USER_AGENT'] : null,
            pys_is_admin_page_request()
        );

        // Same conditions as the send path.
        if ( ! $signals['request_cookies'] ) {
            return;
        }
        if ( ParamBuilderAdapter::is_enabled() ) {
            ParamBuilderAdapter::for_request()->flush_cookies();
        } elseif ( Consent()->checkConsent( 'facebook' ) ) {
            ServerEventHelper::mintBrowserCookies( is_array( $params ) ? $params : array(), $order_bound );
        }
    }

    /**
     * Recognise the visitor this event belongs to.
     *
     * WordPress treats every REST request without an X-WP-Nonce as anonymous
     * (rest_cookie_check_errors() in wp-includes/rest-api.php calls
     * wp_set_current_user(0)), and this route deliberately has no nonce -- see
     * check_permission() for why. Without this, a logged-in visitor's event is
     * built as if nobody were there: no account id in external_id, and no
     * email or name from their profile in advanced matching, while user_role
     * from the page render still says otherwise.
     *
     * Re-validating the logged-in cookie is how pys/v1/dynamic-options already
     * does it. It identifies, it does not authorize: nothing here depends on a
     * capability.
     *
     * @return bool Whether a user was set and has to be unset afterwards.
     */
    protected function authenticateVisitor() {

        return pys_rest_authenticate_visitor();
    }

    /**
     * Check access permissions
     *
     * This is a public tracking endpoint: it must be reachable by anonymous
     * visitors and from aggressively cached HTML, so wp_verify_nonce() and
     * capability checks are intentionally NOT used here (REST nonces are
     * session-bound and roll every 12h, which breaks cached pages).
     *
     * Defense in Depth applied at this layer:
     *   1) Same-origin enforcement via Origin / Referer headers (site and
     *      Polylang / WPML language hosts) blocks the most common
     *      cross-site abuse vector.
     *   2) Payload data is sanitized in sanitize_data() / get_event_args().
     *   3) The `pys_rest_event_permission` filter lets site owners harden
     *      this further (rate limits, bot rules) or relax it on environments
     *      where Origin/Referer is stripped by proxies.
     *
     * @param \WP_REST_Request $request The request object.
     * @return bool
     */
    public function check_permission( $request ) {
        $is_same_origin = pys_rest_is_same_origin( $request );

        // Per-IP rate limiting: max requests per minute per namespace.
        // The limit is configured via the 'pys_check_permission_rate_limit'
        // option (Global Settings > Ajax options). Default is 60 (1 req/sec).
        if ( $is_same_origin && pys_rest_rate_limited( $request, 'pys-facebook/v1' ) ) {
            return new \WP_Error( 'rate_limited', 'Too many requests', array( 'status' => 429 ) );
        }

        /**
         * Filters whether a REST tracking request is allowed.
         *
         * Default: true if the request is same-origin (matching Origin or
         * Referer host), false otherwise. Return true to fully open the
         * endpoint, or implement custom rate limiting / bot filtering.
         *
         * @param bool             $allowed Whether the request is allowed.
         * @param \WP_REST_Request $request The current request object.
         */
        return (bool) apply_filters(
            'pys_rest_event_permission',
            $is_same_origin,
            $request
        );
    }

    /**
     * Get event arguments for REST API
     */
    public function get_event_args() {
        return array(
            'event'      => array(
                'required'          => true,
                'type'              => 'string',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'data'       => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '{}',
                'sanitize_callback' => array( $this, 'sanitize_data' ),
            ),
            'ids'        => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '[]',
                'sanitize_callback' => array( $this, 'sanitize_ids' ),
            ),
            'eventID'    => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'woo_order'  => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '0',
                'sanitize_callback' => array( $this, 'sanitize_order_id' ),
            ),
            'edd_order'  => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '0',
                'sanitize_callback' => array( $this, 'sanitize_order_id' ),
            ),
            'event_slug' => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'order_key'  => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'referrer_url' => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'esc_url_raw',
            ),
            'event_source_url' => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'esc_url_raw',
            ),
        );
    }



    /**
     * Sanitize event data
     *
     * Recursively sanitizes every scalar value inside the decoded payload
     * with `sanitize_text_field()` to prevent injection via nested keys/values.
     *
     * @param mixed $data Data to sanitize.
     * @return array
     */
    public function sanitize_data( $data ) {
        if ( is_string( $data ) ) {
            $decoded = json_decode( $data, true );
            if ( is_array( $decoded ) ) {
                return map_deep( $decoded, 'sanitize_text_field' );
            }
        }
        if ( is_array( $data ) ) {
            return map_deep( $data, 'sanitize_text_field' );
        }
        return [];
    }

    /**
     * Sanitize ids parameter
     */
    public function sanitize_ids( $ids ) {
        if ( is_string( $ids ) ) {
            $decoded = json_decode( $ids, true );
            return is_array( $decoded ) ? $decoded : array();
        }
        return is_array( $ids ) ? $ids : array();
    }

    /**
     * Sanitize order ID
     */
    public function sanitize_order_id( $order_id ) {
        if ( empty( $order_id ) || $order_id === '0' || $order_id === 'null' || $order_id === 'undefined' ) {
            return 0;
        }
        return (int) $order_id;
    }

    /**
     * Convert data to SingleEvent object
     */
    private function data_to_single_event( $event_name, $params, $event_id, $ids, $woo_order, $edd_order, $referrer_url = '', $event_source_url = '', $event_slug = '' ) {
        $singleEvent = new SingleEvent( "", "" );

        $payload = array(
            'name'      => $event_name,
            'eventID'   => $event_id,
            'woo_order' => $woo_order,
            'edd_order' => $edd_order,
            'pixelIds'  => $ids
        );

        // The browser's event id (e_id); the SingleEvent keeps an empty id. It only
        // tells the server which kind of event this is (net_revenue is Purchase-only).
        if ( '' !== $event_slug ) {
            $payload['event_slug'] = $event_slug;
        }

        if ( ! empty( $referrer_url ) && pys_is_valid_public_url( $referrer_url ) ) {
            $payload['referrer_url'] = $referrer_url;
        }

        if ( ! empty( $event_source_url ) && pys_is_valid_public_url( $event_source_url ) ) {
            $payload['event_source_url'] = $event_source_url;
        }

        $singleEvent->addParams( $params );
        $singleEvent->addPayload( $payload );

        return $singleEvent;
    }

    /**
     * Enqueue scripts for frontend
     */
    public function enqueue_scripts() {
        $this->localize_rest_data();
    }

    /**
     * Enqueue admin scripts
     */
    public function enqueue_admin_scripts() {
        $this->localize_rest_data();
    }

    /**
     * Print the route URL as a global on our own source-less handle.
     *
     * Not on 'jquery': WordPress ends that inline block with a
     * `sourceURL=jquery-core-js-extra` comment, and script optimizers that
     * defer jQuery (WP Rocket) wrap every inline script mentioning jquery in a
     * DOMContentLoaded callback. The `var` then never reaches window, and
     * public.js, which picks REST only when the global exists, falls back to
     * admin-ajax.php. The handle name must stay free of "jquery".
     */
    private function localize_rest_data() {
        if ( ! Facebook()->isServerApiEnabled() ) {
            return;
        }

        if ( ! wp_script_is( 'pys-rest', 'registered' ) ) {
            wp_register_script( 'pys-rest', false, array(), PYS_FREE_VERSION, false );
        }

        wp_enqueue_script( 'pys-rest' );

        wp_localize_script( 'pys-rest', 'pysFacebookRest', array(
            'restApiUrl' => rest_url( 'pys-facebook/v1/event' ),
            'debug'      => PYS()->getOption( 'debug_enabled' )
        ) );
    }

    /**
     * Initialize hooks
     */
    public function init() {
        $this->register_routes();
        add_action( 'wp_enqueue_scripts', array( $this, 'enqueue_scripts' ) );
        add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_scripts' ) );
    }
}

/**
 * Accessor function for Facebook REST API
 */
function Facebook_REST_API() {
    static $instance = null;
    if ( $instance === null ) {
        $instance = new Facebook_REST_API();
        $instance->init();
    }
    return $instance;
}
