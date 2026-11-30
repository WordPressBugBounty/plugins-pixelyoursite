<?php
/**
 * One endpoint for the server copies of browser events.
 *
 * POST /wp-json/pys/v1/events carries a list of events for any platform. Each
 * event is built as a request to that platform's own route and goes through
 * the same code: consent, RestAPIGuard::validate(), the route's argument
 * checks, the platform handler. The request as a whole is checked once:
 * origin, rate limit, bot; the visitor is recognised once and the deferred
 * sends run in one task after the response.
 *
 * @package PixelYourSite
 */

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * The pys/v1/events route and its dispatcher.
 */
class EventsEndpoint {

    const REST_NAMESPACE = 'pys/v1';
    const ROUTE          = '/events';

    /** Events one request may carry. */
    const MAX_EVENTS = 50;

    /** Body size one request may have, in bytes. */
    const MAX_BYTES = 65536;

    const STATUS_ACCEPTED = 'accepted';
    const STATUS_REJECTED = 'rejected';
    const STATUS_SKIPPED  = 'skipped';

    /**
     * The single instance.
     *
     * @var EventsEndpoint|null
     */
    private static $instance = null;

    /**
     * The last request prepare() built.
     *
     * @var \WP_REST_Request|null
     */
    private $last = null;

    /**
     * The single instance.
     *
     * @return EventsEndpoint
     */
    public static function instance() {
        if ( null === self::$instance ) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    private function __construct() {
        add_action( 'rest_api_init', array( $this, 'register_routes' ) );
    }

    public function register_routes() {
        register_rest_route(
            self::REST_NAMESPACE,
            self::ROUTE,
            array(
                'methods'             => 'POST',
                'callback'            => array( $this, 'handle' ),
                'permission_callback' => array( $this, 'check_permission' ),
            )
        );
    }

    /**
     * Same rules as the platform routes: same origin, then one hit on the
     * rate limit for the whole request.
     *
     * @param \WP_REST_Request $request
     * @return bool|\WP_Error
     */
    public function check_permission( $request ) {
        $is_same_origin = pys_rest_is_same_origin( $request );

        if ( $is_same_origin && pys_rest_rate_limited( $request, self::REST_NAMESPACE ) ) {
            return new \WP_Error( 'rate_limited', 'Too many requests', array( 'status' => 429 ) );
        }

        /** This filter is documented in modules/facebook/class-facebook-rest-api.php */
        return (bool) apply_filters( 'pys_rest_event_permission', $is_same_origin, $request );
    }

    /**
     * Platform => handler. A handler has get_event_args(), prepare_event(),
     * uses_queue() and send_prepared(); before_deferral() and is_enabled() are
     * optional. Add-ons register theirs on `pys_events_endpoint_handlers`.
     *
     * @return array
     */
    public function handlers() {
        $handlers = array(
            'facebook' => Facebook_REST_API(),
            'openai'   => OpenAI_REST_API(),
        );

        /**
         * Filters the platforms the batch endpoint accepts events for.
         *
         * @param array $handlers Platform slug => handler object.
         */
        $handlers = apply_filters( 'pys_events_endpoint_handlers', $handlers );

        return is_array( $handlers ) ? $handlers : array();
    }

    /**
     * Check the request, then each event; send the accepted ones after the response.
     *
     * @param \WP_REST_Request $request
     * @return \WP_REST_Response|\WP_Error
     */
    public function handle( $request ) {
        if ( strlen( (string) $request->get_body() ) > self::MAX_BYTES ) {
            return new \WP_Error( 'pys_events_too_large', 'Request body is too large.', array( 'status' => 413 ) );
        }

        $body = $request->get_json_params();
        if ( ! is_array( $body ) ) {
            // A beacon may arrive without the JSON content type.
            $body = json_decode( (string) $request->get_body(), true );
        }
        $events = is_array( $body ) && isset( $body['events'] ) ? $body['events'] : null;

        if ( ! is_array( $events ) || empty( $events ) || array_values( $events ) !== $events ) {
            return new \WP_Error( 'pys_events_missing', 'No events in the request.', array( 'status' => 400 ) );
        }
        if ( count( $events ) > self::MAX_EVENTS ) {
            return new \WP_Error( 'pys_events_too_many', 'Too many events in one request.', array( 'status' => 413 ) );
        }

        // 200, never 4xx: an error would send the JS to the old routes.
        if ( PYS()->skip_server_events_for_bot( $request ) ) {
            return new \WP_REST_Response( array( 'results' => array_fill( 0, count( $events ), self::result( self::STATUS_SKIPPED, 'bot' ) ) ), 200 );
        }

        $page     = isset( $body['page'] ) && is_array( $body['page'] ) ? $body['page'] : array();
        $handlers = $this->handlers();
        $results  = array();
        $jobs     = array(); // Platform => array( handler, events, request ).

        foreach ( $events as $i => $event ) {
            $outcome = $this->prepare( $event, $page, $handlers, $request );

            if ( $outcome instanceof SingleEvent ) {
                $platform = $event['platform'];
                if ( ! isset( $jobs[ $platform ] ) ) {
                    $jobs[ $platform ] = array(
                        'handler' => $handlers[ $platform ],
                        'events'  => array(),
                        'request' => $this->last,
                    );
                }
                $jobs[ $platform ]['events'][] = $outcome;
                $results[ $i ]                 = self::result( self::STATUS_ACCEPTED );
            } else {
                $results[ $i ] = $outcome;
            }
        }

        $this->send( $jobs );

        return new \WP_REST_Response( array( 'results' => array_values( $results ) ), 200 );
    }

    /**
     * One event: checked and built exactly as its platform route would.
     *
     * @param mixed            $event
     * @param array            $page     Page-level url / referrer
     * @param array            $handlers
     * @param \WP_REST_Request $outer    The batch request
     * @return SingleEvent|array The event, or its result entry
     */
    private function prepare( $event, array $page, array $handlers, $outer ) {
        if ( ! is_array( $event ) || empty( $event['platform'] ) || ! is_string( $event['platform'] ) ) {
            return self::result( self::STATUS_REJECTED, 'invalid_event' );
        }

        $platform = $event['platform'];
        if ( ! isset( $handlers[ $platform ] ) || ! is_object( $handlers[ $platform ] ) ) {
            return self::result( self::STATUS_SKIPPED, 'unknown_platform' );
        }

        $handler = $handlers[ $platform ];
        if ( method_exists( $handler, 'is_enabled' ) && ! $handler->is_enabled() ) {
            return self::result( self::STATUS_SKIPPED, 'disabled' );
        }

        $name = isset( $event['event'] ) && is_scalar( $event['event'] ) ? (string) $event['event'] : '';
        if ( ! pys_server_event_has_consent( $platform, $name ) ) {
            return self::result( self::STATUS_SKIPPED, 'no_consent' );
        }

        $request = $this->build_request( $platform, $event, $page, $outer );

        // As the REST server runs them: the guard first (rest_pre_dispatch),
        // then the route's argument checks, then the handler.
        $verdict = RestAPIGuard::instance()->validate( $request );
        if ( is_wp_error( $verdict ) ) {
            return self::result( self::STATUS_REJECTED, $verdict->get_error_code() );
        }

        $args = $handler->get_event_args();
        $request->set_attributes( array( 'args' => $args ) );
        $defaults = array();
        foreach ( $args as $arg_name => $arg ) {
            if ( is_array( $arg ) && array_key_exists( 'default', $arg ) ) {
                $defaults[ $arg_name ] = $arg['default'];
            }
        }
        $request->set_default_params( $defaults );

        $checked = $request->has_valid_params();
        if ( is_wp_error( $checked ) ) {
            return self::result( self::STATUS_REJECTED, $checked->get_error_code() );
        }
        $checked = $request->sanitize_params();
        if ( is_wp_error( $checked ) ) {
            return self::result( self::STATUS_REJECTED, $checked->get_error_code() );
        }

        $prepared = $handler->prepare_event( $request );
        if ( is_wp_error( $prepared ) ) {
            return self::result( self::STATUS_REJECTED, $prepared->get_error_code() );
        }
        if ( ! $prepared instanceof SingleEvent ) {
            return self::result( self::STATUS_REJECTED, 'invalid_event' );
        }

        $this->last = $request;

        return $prepared;
    }

    /**
     * The event as a request to its platform route, with the fields the
     * browser used to send there. Page-level url / referrer fill what the
     * event does not carry; headers come from the batch request.
     *
     * @param string           $platform
     * @param array            $event
     * @param array            $page
     * @param \WP_REST_Request $outer
     * @return \WP_REST_Request
     */
    private function build_request( $platform, array $event, array $page, $outer ) {
        $request = new \WP_REST_Request( 'POST', '/pys-' . $platform . '/v1/event' );

        foreach ( array( 'referer', 'origin', 'user_agent' ) as $header ) {
            $value = $outer->get_header( $header );
            if ( null !== $value ) {
                $request->set_header( $header, $value );
            }
        }

        $params = array();
        foreach ( array( 'event', 'event_slug', 'eventID', 'woo_order', 'edd_order', 'order_key' ) as $key ) {
            if ( isset( $event[ $key ] ) && is_scalar( $event[ $key ] ) ) {
                $params[ $key ] = (string) $event[ $key ];
            }
        }
        // The platform routes take these as JSON strings.
        foreach ( array( 'data', 'ids' ) as $key ) {
            if ( isset( $event[ $key ] ) ) {
                $params[ $key ] = is_array( $event[ $key ] ) ? wp_json_encode( $event[ $key ] ) : (string) $event[ $key ];
            }
        }

        $url = '';
        if ( isset( $event['url'] ) && is_string( $event['url'] ) ) {
            $url = $event['url'];
        } elseif ( isset( $page['url'] ) && is_string( $page['url'] ) ) {
            $url = $page['url'];
        }
        $referrer = '';
        if ( isset( $event['referrer_url'] ) && is_string( $event['referrer_url'] ) ) {
            $referrer = $event['referrer_url'];
        } elseif ( isset( $page['referrer'] ) && is_string( $page['referrer'] ) ) {
            $referrer = $page['referrer'];
        }
        if ( '' !== $url ) {
            $params['event_source_url'] = $url;
        }
        if ( '' !== $referrer ) {
            $params['referrer_url'] = $referrer;
        }

        $request->set_body_params( $params );

        return $request;
    }

    /**
     * Queue writes now, everything else in one task after the response.
     *
     * @param array $jobs platform => array( handler, events, request )
     * @return void
     */
    private function send( array $jobs ) {
        $queued = array();
        $later  = array();
        foreach ( $jobs as $job ) {
            if ( $job['handler']->uses_queue() ) {
                $queued[] = $job;
            } else {
                $later[] = $job;
            }
        }

        if ( $queued ) {
            self::run( $queued );
        }

        if ( $later ) {
            foreach ( $later as $job ) {
                if ( method_exists( $job['handler'], 'before_deferral' ) ) {
                    $job['handler']->before_deferral( $job['request'] );
                }
            }
            pys_run_after_rest_response(
                function () use ( $later ) {
                    self::run( $later );
                }
            );
        }
    }

    /**
     * Send each platform's events with the visitor recognised once.
     *
     * @param array $jobs
     * @return void
     */
    private static function run( array $jobs ) {
        $authenticated = pys_rest_authenticate_visitor();
        try {
            foreach ( $jobs as $job ) {
                try {
                    $job['handler']->send_prepared( $job['events'] );
                } catch ( \Throwable $e ) {
                    PYS()->getLog()->error( 'Events endpoint: send failed', $e );
                }
            }
        } finally {
            if ( $authenticated ) {
                wp_set_current_user( 0 );
            }
        }
    }

    /**
     * One entry of the response's results.
     *
     * @param string $status
     * @param string $code
     * @return array
     */
    private static function result( $status, $code = '' ) {
        return '' === $code ? array( 'status' => $status ) : array(
            'status' => $status,
            'code'   => $code,
        );
    }
}
