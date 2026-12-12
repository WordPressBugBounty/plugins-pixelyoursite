<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}
/*
 * @see https://github.com/facebook/facebook-php-business-sdk
 * This class use for sending facebook server events
 */

require_once PYS_FREE_PATH . '/modules/facebook/facebook-server-async-task.php';
require_once PYS_FREE_PATH . '/modules/facebook/PYSServerEventHelper.php';

use PYS_PRO_GLOBAL\FacebookAds\Api;
use PYS_PRO_GLOBAL\FacebookAds\Http\Exception\RequestException;
use PYS_PRO_GLOBAL\FacebookAds\Object\ServerSide\EventRequest;


class FacebookServer {

    private static $_instance;
    private $isEnabled;
    private $hours = ['00-01', '01-02', '02-03', '03-04', '04-05', '05-06', '06-07', '07-08',
        '08-09', '09-10', '10-11', '11-12', '12-13', '13-14', '14-15', '15-16', '16-17',
        '17-18', '18-19', '19-20', '20-21', '21-22', '22-23', '23-24'
    ];
    private $access_token;
    private $testCode;
    private $isDebug;

    public static function instance() {

        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;

    }


    public function __construct() {
        add_action('init', array($this, 'init'));
    }

    public function init()
    {
        $this->isEnabled = Facebook()->enabled() && Facebook()->isServerApiEnabled();
        $this->isDebug = PYS()->getOption( 'debug_enabled' );

        if($this->isEnabled) {
            // Classic hook for checkout page
            add_action( 'woocommerce_checkout_update_order_meta', array( $this, 'saveFbTagsInOrder' ), 10, 1 );
            // Hook for Store API (passes WC_Order object instead of order_id)
            add_action( 'woocommerce_store_api_checkout_update_order_meta', array( $this, 'saveFbTagsInOrder' ), 10, 1 );
            add_action( 'edd_insert_payment', array( $this, 'saveFbTagsInEddOrder' ), 10, 1 );
            add_action( 'wp_ajax_pys_api_event',array($this,"catchAjaxEvent"));
            add_action( 'wp_ajax_nopriv_pys_api_event', array($this,"catchAjaxEvent"));
            add_action( 'woocommerce_remove_cart_item', array($this, 'trackRemoveFromCartEvent'), 10, 2);
            //add_action( 'woocommerce_add_to_cart', array($this, 'trackAddToCartEvent'), 40, 4);

            //add_action( 'woocommerce_order_status_completed', array( $this, 'completed_purchase' ) );
            // initialize the s2s event async task
            new FacebookAsyncTask();
        }
    }

    /**
     * Snapshot the per-page referrer URL into each event's payload.
     *
     * Reads $_SERVER['HTTP_REFERER'] of the current synchronous request —
     * the URL of the page where the event actually happened. Must run before
     * the event is serialized into the wp-async-task queue: by the time the
     * loopback handler executes, HTTP_REFERER belongs to the loopback itself
     * and is meaningless.
     *
     * @param SingleEvent[] $events
     */
    private function snapshotReferrerOnEvents( $events ) {
        if ( empty( $events ) ) {
            return;
        }
        $referrer = pys_snapshot_event_referrer_url();
        if ( empty( $referrer ) ) {
            return;
        }
        foreach ( $events as $event ) {
            if ( $event instanceof SingleEvent && empty( $event->getPayloadValue( 'referrer_url' ) ) ) {
                $event->addPayload( [ 'referrer_url' => $referrer ] );
            }
        }
    }

    /**
     * "Don't track search pages" (Sensitive Data): events PHP builds during an AJAX
     * request (add to cart, remove from cart) have no page URL of their own, so the
     * request's referrer decides. Order events always stay.
     *
     * @param array $events
     * @return array
     */
    private function withoutSearchPageEvents( $events ) {
        if ( ! is_array( $events ) ) {
            return $events;
        }

        $kept = array();
        foreach ( $events as $key => $event ) {
            $order_event = $event instanceof SingleEvent
                && ( ! empty( $event->payload['woo_order'] ) || ! empty( $event->payload['edd_order'] ) );
            if ( $event instanceof SingleEvent && SensitiveData::hookEventFromSearchPage( $order_event ) ) {
                continue;
            }
            $kept[ $key ] = $event;
        }

        return $kept;
    }

    /**
     * Send event in shutdown hook (not work in ajax)
     * @param SingleEvent[] $events
     */
    public function sendEventsAsync($events) {

        $events = $this->withoutSearchPageEvents( $events );

        $this->snapshotReferrerOnEvents( $events );

        $serverEvents = [];
        foreach ($events as $event) {
            $ids = $event->payload['pixelIds'];
            $serverEvents[] = [
                "pixelIds" => $ids,
                "event" => ServerEventHelper::mapEventToServerEvent($event)
            ];
        }

        if(count($serverEvents) > 0) {
            do_action('pys_send_server_event', $serverEvents);
        }
    }

    /**
     * Send Event Now
     *
     * @param SingleEvent[] $events
     */
    public function sendEventsNow($events) {

        $events = $this->withoutSearchPageEvents( $events );

        $this->snapshotReferrerOnEvents( $events );

        foreach ($events as $event) {
            $serverEvent = ServerEventHelper::mapEventToServerEvent($event);
            $ids = $event->payload['pixelIds'] ?? null;
            if ( empty( $ids ) ) {
                continue; // Skip events with no destination pixels
            }

            $this->sendEvent($ids,$serverEvent);
        }
    }


    /**
     * Tracks a completed purchase
     *
     * @param int $order_id the order ID
     */
    function completed_purchase($order_id) {
        $order = wc_get_order($order_id);
        if(!$order
            || $order->get_meta( '_pys_purchase_event_fired', true )
            || !PYS()->getOption( 'woo_purchase_enabled' )) {
            return;
        }
        add_filter("pys_woo_checkout_order_id",function () use ($order_id) {return $order_id;});
        $event = EventsWoo()->getEvent('woo_purchase');
        if ( $event == null ) {
            return;
        }
        $events = Facebook()->generateEvents($event);

        foreach ($events as $singleEvent) {
            if(isset($_COOKIE['pys_landing_page']))
                $singleEvent->addParams(['landing_page'=>$_COOKIE['pys_landing_page']]);
        }

        $this->sendEventsNow($events);
    }

    function trackAddToCartEvent($cart_item_key, $product_id, $quantity, $variation_id) {
        if(EventsWoo()->isReadyForFire("woo_add_to_cart_on_button_click")
            && PYS()->getOption('woo_add_to_cart_catch_method') == "add_cart_js")
        {
            PYS()->getLog()->debug('trackAddToCartEvent send fb server with out browser event');
            if( !empty($variation_id)
                && $variation_id > 0
                && !Facebook\Helpers\facebookVariableAsSimple()
            ) {
                $_product_id = $variation_id;
            } else {
                $_product_id = $product_id;
            }

            $event =  new SingleEvent("woo_add_to_cart_on_button_click",EventTypes::$DYNAMIC,'woo');
            $event->args = ['productId' => $_product_id,'quantity' => $quantity];
            // Remove only our own callback, not everything on the hook.
            $conditional_post_id = function($id) use ($product_id) { return $product_id; };
            add_filter('pys_conditional_post_id', $conditional_post_id);
            $events = Facebook()->generateEvents($event);
            remove_filter('pys_conditional_post_id', $conditional_post_id);

            foreach ($events as $singleEvent) {

                if(isset($_COOKIE['pys_landing_page']))
                    $singleEvent->addParams(['landing_page'=>$_COOKIE['pys_landing_page']]);

                if(isset($_COOKIE["pys_fb_event_id"])) {
                    $singleEvent->payload['eventID'] = json_decode(stripslashes($_COOKIE["pys_fb_event_id"]))->AddToCart;
                }
            }

            $this->sendEventsAsync($events);
        }

    }

    /**
     * @param String $cart_item_key
     * @param \WC_Cart $cart
     */

    function trackRemoveFromCartEvent ($cart_item_key,$cart) {
        if ( PYS()->skip_server_events_for_bot() ) {
            return;
        }
        $eventId = 'woo_remove_from_cart';
        PYS()->getLog()->debug('trackRemoveFromCartEvent');

        $item = $cart->get_cart_item($cart_item_key);


        if ( PYS()->getOption( 'woo_remove_from_cart_enabled' ) && pys_server_event_has_consent( 'facebook', 'RemoveFromCart' ) ) {
            PYS()->getLog()->debug('trackRemoveFromCartEvent send fb server with out browser event');
            $event = new SingleEvent("woo_remove_from_cart",EventTypes::$STATIC,'woo');
            $event->args=['item'=>$item];

            $events = Facebook()->generateEvents($event);

            foreach ($events as $singleEvent) {
                $singleEvent->addParams(getStandardParams());
                if(isset($_COOKIE['pys_landing_page'])){
                    $singleEvent->addParams(['landing_page'=>$_COOKIE['pys_landing_page']]);
                }
                if(isset($_COOKIE["pys_fb_event_id"])) {
                    $singleEvent->payload['eventID'] = json_decode(stripslashes($_COOKIE["pys_fb_event_id"]))->RemoveFromCart;
                }

            }

            $this->sendEventsAsync($events);
        }
    }

    /*
     * If server message is blocked by gprg or it dynamic
     * we send data by ajax request from js and send the same data like browser event
     */
    function catchAjaxEvent() {
        // Crawlers run our inline scripts; drop their events before any work
        // or logging. wp_send_json_success() dies.
        if ( PYS()->skip_server_events_for_bot() ) {
            wp_send_json_success();
        }

        PYS()->getLog()->debug('catchAjaxEvent send fb server from ajax');
        $event = $_POST['event'];
        $data = isset($_POST['data']) ? $_POST['data'] : array();
        $ids = $_POST['ids'];
        $eventID = $_POST['eventID'];
        // This handler is reached through admin-ajax, which never passes through
        // rest_pre_dispatch, so RestAPIGuard never sees this request.
        $wooOrder = isset($_POST['woo_order']) && is_numeric($_POST['woo_order']) ? (int) $_POST['woo_order'] : null;
        $eddOrder = isset($_POST['edd_order']) && is_numeric($_POST['edd_order']) ? (int) $_POST['edd_order'] : null;


        if ( empty( $_REQUEST['ajax_event'] ) || !wp_verify_nonce( $_REQUEST['ajax_event'], 'ajax-event-nonce' ) ) {
            wp_die();
            return;
        }

        if($event == "hCR") $event="CompleteRegistration"; // de mask completer registration event if it was hidden

        if ( ! pys_server_event_has_consent( 'facebook', (string) $event ) ) {
            wp_die();
            return;
        }

        // "Don't track search pages" (Sensitive Data): an event from a search page
        // does not reach Meta. Order events are never blocked.
        if ( SensitiveData::ajaxEventFromSearchPage( ! empty( $wooOrder ) || ! empty( $eddOrder ) ) ) {
            wp_die();
            return;
        }

        // The browser's event id (e_id). The SingleEvent keeps an empty id; the slug
        // only tells the server which kind of event this is (net_revenue is Purchase-only).
        $eventSlug = isset($_POST['event_slug']) && is_scalar($_POST['event_slug']) ? sanitize_key(wp_unslash($_POST['event_slug'])) : '';

        $singleEvent = $this->dataToSingleEvent($event,$data,$eventID,$ids,$wooOrder,$eddOrder,$eventSlug);

        $this->sendEventsNow([$singleEvent]);

        wp_die();
    }

    /**
     * @param $eventName
     * @param $params
     * @param $eventID
     * @param $ids
     * @param $wooOrder
     * @param $eddOrder
     * @param string $eventSlug
     * @return SingleEvent
     */
    private function dataToSingleEvent($eventName,$params,$eventID,$ids,$wooOrder,$eddOrder,$eventSlug = '') {
        $singleEvent = new SingleEvent("","");

        $payload = [
            'name' => $eventName,
            'eventID'   => $eventID,
            'woo_order' => $wooOrder,
            'edd_order' => $eddOrder,
            'pixelIds'  => $ids
        ];
        if ( $eventSlug !== '' ) {
            $payload['event_slug'] = $eventSlug;
        }
        $singleEvent->addParams($params);
        $singleEvent->addPayload($payload);

        return $singleEvent;
    }



    /**
     * Send event for each pixel id
     * @param array $pixel_Ids //array of facebook ids
     * @param \PYS_PRO_GLOBAL\FacebookAds\Object\ServerSide\Event $event //One Facebook event object
     */
    function sendEvent($pixel_Ids, $event) {

        if (!$event || apply_filters('pys_disable_server_event_filter',false)) {
            return;
        }

        if(!$this->access_token) {
            $this->access_token = Facebook()->getApiToken();
            $this->testCode = Facebook()->getApiTestCode();
        }
        if ( (! is_array( $pixel_Ids ) && ! is_object( $pixel_Ids )) || empty( $pixel_Ids ) ) {
            return;
        }
        foreach($pixel_Ids  as $pixel_Id) {

            if(empty($this->access_token[$pixel_Id])) continue;

            if ( ! ServerSendGuard::allow( 'facebook' ) ) {
                continue;
            }

            $event->setEventId($event->getEventId());

            $api = Api::init(null, null, $this->access_token[$pixel_Id],false);
            $opts = $api->getHttpClient()->getAdapter()->getOpts();
            if ($opts instanceof \ArrayObject) {
                // CURLOPT_TIMEOUT was never set here, so the total transfer time
                // was unbounded; and the offsetExists() guard meant even the
                // connect timeout was skipped unless the SDK had pre-seeded it.
                $opts->offsetSet(CURLOPT_CONNECTTIMEOUT, ServerSendGuard::timeout(pys_server_connect_timeout()));
                $opts->offsetSet(CURLOPT_TIMEOUT, ServerSendGuard::timeout(pys_server_request_timeout()));

                // Certificate checks stay on. The filter is an opt-in for a
                // host with a broken CA bundle, and says so in the log.
                if ( apply_filters( 'pys_fb_insecure_tls', false ) ) {
                    $opts->offsetSet(CURLOPT_SSL_VERIFYPEER, false);
                    $opts->offsetSet(CURLOPT_SSL_VERIFYHOST, false);
                    PYS()->getLog()->error('TLS certificate verification is disabled by the pys_fb_insecure_tls filter');
                }

                $api->getHttpClient()->getAdapter()->setOpts($opts);
            }
            /**
             * filter pys_before_send_fb_server_event
             * Help add custom options or get data from event before send
             * FacebookAds\Object\ServerSide\Event $event
             * String $pixel_Id
             * String EventId
             */
            $event = apply_filters("pys_before_send_fb_server_event",$event,$pixel_Id,$event->getEventId());

            $request = (new EventRequest($pixel_Id))->setEvents([$event]);
            $request->setPartnerAgent("dvpixelyoursite");
            if(!empty($this->testCode[$pixel_Id])) {
                $request->setTestEventCode($this->testCode[$pixel_Id]);
            }

            PYS()->getLog()->debug('Send FB server event',$request);
            try{
                $response = $request->execute();
                PYS()->getLog()->debug('Response from FB server',$response);
            } catch (\Exception   $e) {
                if($e instanceof RequestException) {
                    PYS()->getLog()->error('Error send FB server event '.$e->getErrorUserMessage(),$e->getResponse());
                } else {
                    PYS()->getLog()->error('Error send FB server event',$e);
                    // The SDK's curl adapter reports a transport failure with the curl errno.
                    if ( (int) $e->getCode() > 0 ) {
                        ServerSendGuard::failed( 'facebook', 'cURL error ' . (int) $e->getCode() . ': ' . $e->getMessage() );
                    }
                }
            }
        }
    }

    public function saveFbTagsInOrder($order_param) {
        $pysData = [];
        $pysData['fbc'] = ServerEventHelper::getFbc();
        // Only a value Meta's own library would keep: an invalid one stored here
        // would be replayed on the order's later events.
        $fbp = ServerEventHelper::getFbp();
        $pysData['fbp'] = pys_fbp_is_valid( $fbp ) ? $fbp : null;

        $order = wc_get_order($order_param);
        if (isWooCommerceVersionGte('3.0.0') && !empty($order)) {
            // WooCommerce >= 3.0
                $order->update_meta_data("pys_fb_cookie", $pysData);
                $order->save();
        } else {
            // WooCommerce < 3.0
            if(!empty($order_param)){
                update_post_meta($order_param, 'pys_fb_cookie', $pysData);
            }
        }
    }

    public function saveFbTagsInEddOrder( $payment_id ) {
        // Same snapshot the Woo order gets: a gateway webhook, cron or wp-admin
        // sends the Purchase later without the buyer's cookies.
        if ( ! pys_edd_order_snapshot_allowed( $payment_id ) || ! function_exists( 'edd_update_payment_meta' ) ) {
            return;
        }

        $pysData = [];
        $pysData['fbc'] = ServerEventHelper::getFbc();
        $fbp = ServerEventHelper::getFbp();
        $pysData['fbp'] = pys_fbp_is_valid( $fbp ) ? $fbp : null;

        edd_update_payment_meta( (int) $payment_id, 'pys_fb_cookie', $pysData );
    }

}

/**
 * @return FacebookServer
 */
function FacebookServer() {
    return FacebookServer::instance();
}

FacebookServer();





