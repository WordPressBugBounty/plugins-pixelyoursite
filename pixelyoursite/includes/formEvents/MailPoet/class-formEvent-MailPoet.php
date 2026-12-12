<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * MailPoet subscription forms as a form trigger.
 *
 * An AJAX submission marks the form with a success class or returns a redirect
 * URL, both seen in the browser. A submission without JavaScript is not tracked.
 */
class FormEventMailPoet extends Settings implements FormEventsFactory {

    private static $_instance;

    public static function instance() {
        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;
    }

    public function __construct() {
        parent::__construct( 'MailPoet' );

        $this->locateOptions(
            PYS_FREE_PATH . '/includes/formEvents/options_fields.json',
            PYS_FREE_PATH . '/includes/formEvents/options_defaults.json'
        );

        if ( $this->isActivePlugin() ) {
            add_filter( 'pys_form_event_factory', [ $this, 'register' ] );
        }
    }

    function register( $list ) {
        $list[] = $this;
        return $list;
    }

    public function getSlug() {
        return 'mailpoet';
    }

    public function getName() {
        return 'MailPoet';
    }

    function isEnabled() {
        return $this->getOption( 'enabled' );
    }

    function isActivePlugin() {
        if ( ! function_exists( 'is_plugin_active' ) ) {
            include_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        // MailPoet stays inactive when its requirements (e.g. WooCommerce version) are not met.
        return is_plugin_active( 'mailpoet/mailpoet.php' ) && defined( 'MAILPOET_VERSION' );
    }

    /**
     * MailPoet keeps forms in its own table and has no public API to list them.
     */
    function getForms() {
        return FormListCache::remember( 'forms-mailpoet', function () {
            global $wpdb;
            // The prefix is filterable in MailPoet; Env holds the effective one.
            $prefix = class_exists( '\MailPoet\Config\Env' ) && ! empty( \MailPoet\Config\Env::$dbPrefix )
                ? \MailPoet\Config\Env::$dbPrefix
                : $wpdb->prefix . 'mailpoet_';
            $table  = $prefix . 'forms';

            // phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery
            if ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) ) !== $table ) {
                return array();
            }
            $rows = $wpdb->get_results( "SELECT id, name FROM `{$table}` WHERE status = 'enabled' AND deleted_at IS NULL ORDER BY id" );
            // phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery

            return wp_list_pluck( (array) $rows, 'name', 'id' );
        } );
    }

    function getOptions() {
        return array(
            'name'          => $this->getName(),
            'enabled'       => $this->getOption( 'enabled' ),
            'form_ID_event' => $this->getOption( 'form_ID_event' ),
        );
    }

}

/**
 * @return FormEventMailPoet
 */
function FormEventMailPoet() {
    return FormEventMailPoet::instance();
}

FormEventMailPoet();
