<?php

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * OpenAI Ads REST endpoint for browser-originated server events.
 */
class OpenAI_REST_API {

    /**
     * Register REST API routes
     */
    public function register_routes() {
        add_action( 'rest_api_init', array( $this, 'register_rest_routes' ) );
    }

    public function register_rest_routes() {
        register_rest_route( 'pys-openai/v1', '/event', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_openai_event' ),
            'permission_callback' => array( $this, 'check_permission' ),
            'args'                => $this->get_event_args(),
        ) );
    }

    /**
     * Handle one browser-originated event.
     *
     * @param \WP_REST_Request $request
     * @return \WP_REST_Response|\WP_Error
     */
    public function handle_openai_event( $request ) {

        if ( ! OpenAI()->isServerApiEnabled() ) {
            return new \WP_Error( 'api_disabled', 'OpenAI Conversions API is disabled', array( 'status' => 400 ) );
        }

        $event = $request->get_param( 'event' );

        if ( empty( $event ) || empty( $request->get_param( 'ids' ) ) ) {
            return new \WP_Error(
                'missing_parameters',
                'Missing mandatory parameters: event and ids',
                array( 'status' => 400 )
            );
        }

        if ( ! pys_server_event_has_consent( 'openai', (string) $event ) ) {
            return new \WP_REST_Response(
                array(
                    'success' => false,
                    'reason'  => 'no_consent',
                ),
                200
            );
        }

        $single_event = $this->prepare_event( $request );

        // Authentication and the send both run inside the task: the user is needed
        // while the payload is built in sendEventsNow(), and it may run after the
        // response (see pys_run_after_rest_response()).
        $send = function () use ( $single_event ) {
            $authenticated = false;
            try {
                $authenticated = $this->authenticateVisitor();
                $this->send_prepared( array( $single_event ) );
            } catch ( \Throwable $e ) {
                PYS()->getLog()->error( 'OpenAI REST event send failed', $e );
            } finally {
                if ( $authenticated ) {
                    // Back to the state this request had before us: anonymous.
                    wp_set_current_user( 0 );
                }
            }
        };

        pys_run_after_rest_response( $send );

        return new \WP_REST_Response( array( 'success' => true ), 200 );
    }

    /**
     * Whether events for this platform are sent at all.
     *
     * @return bool
     */
    public function is_enabled() {
        return OpenAI()->enabled() && OpenAI()->isServerApiEnabled();
    }

    /**
     * The route's event, parsed and built; nothing is sent.
     *
     * @param \WP_REST_Request $request
     * @return SingleEvent|\WP_Error
     */
    public function prepare_event( $request ) {
        $event = $request->get_param( 'event' );
        $ids   = $request->get_param( 'ids' );

        if ( empty( $event ) || empty( $ids ) ) {
            return new \WP_Error(
                'missing_parameters',
                'Missing mandatory parameters: event and ids',
                array( 'status' => 400 )
            );
        }

        if ( 'hCR' === $event ) {
            $event = 'CompleteRegistration';
        }

        $source_url = $request->get_param( 'event_source_url' );

        if ( empty( $source_url ) ) {

            $referer = $request->get_header( 'referer' );

            if ( ! empty( $referer ) ) {
                $source_url = esc_url_raw( $referer );
            }
        }

        $data = $request->get_param( 'data' );

        return OpenAIServer()->dataToSingleEvent(
            $event,
            is_array( $data ) ? $data : array(),
            $request->get_param( 'eventID' ),
            $ids,
            $request->get_param( 'woo_order' ),
            $request->get_param( 'edd_order' ),
            $source_url
        );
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
     * Send the prepared events.
     *
     * @param SingleEvent[] $events
     * @return void
     */
    public function send_prepared( array $events ) {
        OpenAIServer()->sendEventsNow( $events );
    }

    /**
     * Recognise the visitor this event belongs to.
     *
     * @return bool Whether a user was set and has to be unset afterwards.
     */
    private function authenticateVisitor() {

        return pys_rest_authenticate_visitor();
    }

    /**
     * Check access permissions.
     *
     * @param \WP_REST_Request $request
     * @return bool|\WP_Error
     */
    public function check_permission( $request ) {

        $is_same_origin = pys_rest_is_same_origin( $request );

        // Per-IP rate limit, per namespace, configured in Global Settings.
        if ( $is_same_origin && pys_rest_rate_limited( $request, 'pys-openai/v1' ) ) {
            return new \WP_Error( 'rate_limited', 'Too many requests', array( 'status' => 429 ) );
        }

        return (bool) apply_filters( 'pys_rest_event_permission', $is_same_origin, $request );
    }

    /**
     * @return array
     */
    public function get_event_args() {

        return array(
            'event'            => array(
                'required'          => true,
                'type'              => 'string',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'data'             => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '{}',
                'sanitize_callback' => array( $this, 'sanitize_data' ),
            ),
            'ids'              => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '[]',
                'sanitize_callback' => array( $this, 'sanitize_ids' ),
            ),
            'eventID'          => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'woo_order'        => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '0',
                'sanitize_callback' => array( $this, 'sanitize_order_id' ),
            ),
            'edd_order'        => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '0',
                'sanitize_callback' => array( $this, 'sanitize_order_id' ),
            ),
            'order_key'        => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'sanitize_text_field',
            ),
            'event_slug'       => array(
                'required'          => false,
                'type'              => 'string',
                'default'           => '',
                'sanitize_callback' => 'sanitize_text_field',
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
     * Recursively sanitise every scalar in the decoded payload.
     *
     * @param mixed $data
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

        return array();
    }

    /**
     * @param mixed $ids
     * @return array
     */
    public function sanitize_ids( $ids ) {

        if ( is_string( $ids ) ) {
            $decoded = json_decode( $ids, true );
            $ids     = is_array( $decoded ) ? $decoded : array( $ids );
        }

        if ( ! is_array( $ids ) ) {
            return array();
        }

        return array_values( array_filter( array_map( 'sanitize_text_field', $ids ) ) );
    }

    /**
     * @param mixed $order_id
     * @return int
     */
    public function sanitize_order_id( $order_id ) {

        if ( empty( $order_id ) || $order_id === '0' || $order_id === 'null' || $order_id === 'undefined' ) {
            return 0;
        }

        return (int) $order_id;
    }

    /**
     * Hand the route URL to the browser.
     */
    public function enqueue_scripts() {

        if ( ! OpenAI()->isServerApiEnabled() ) {
            return;
        }

        // Our own source-less handle, not 'jquery': see
        // Facebook_REST_API::localize_rest_data().
        if ( ! wp_script_is( 'pys-rest', 'registered' ) ) {
            wp_register_script( 'pys-rest', false, array(), PYS_FREE_VERSION, false );
        }

        wp_enqueue_script( 'pys-rest' );

        wp_localize_script( 'pys-rest', 'pysOpenAIRest', array(
            'restApiUrl' => rest_url( 'pys-openai/v1/event' ),
            'debug'      => PYS()->getOption( 'debug_enabled' ),
        ) );
    }

    public function init() {
        $this->register_routes();
        add_action( 'wp_enqueue_scripts', array( $this, 'enqueue_scripts' ) );
    }
}

/**
 * Accessor function for the OpenAI REST API
 *
 * @return OpenAI_REST_API
 */
function OpenAI_REST_API() {

    static $instance = null;

    if ( $instance === null ) {
        $instance = new OpenAI_REST_API();
        $instance->init();
    }

    return $instance;
}
