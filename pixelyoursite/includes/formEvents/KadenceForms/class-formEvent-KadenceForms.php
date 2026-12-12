<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * Kadence Blocks advanced forms as a form trigger.
 *
 * Forms submit over AJAX; the block dispatches 'kb-advanced-form-success'
 * before any redirect. The legacy Kadence form block has no form list and
 * stays on the generic submit tracking.
 */
class FormEventKadenceForms extends Settings implements FormEventsFactory {

    const POST_TYPE = 'kadence_form';

    private static $_instance;

    public static function instance() {
        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;
    }

    public function __construct() {
        parent::__construct( 'KadenceForms' );

        $this->locateOptions(
            PYS_FREE_PATH . '/includes/formEvents/options_fields.json',
            PYS_FREE_PATH . '/includes/formEvents/options_defaults.json'
        );

        if ( $this->isActivePlugin() ) {
            add_filter( 'pys_form_event_factory', [ $this, 'register' ] );
            FormListCache::flushOnChange( self::POST_TYPE );
        }
    }

    function register( $list ) {
        $list[] = $this;
        return $list;
    }

    public function getSlug() {
        return 'kadence_forms';
    }

    public function getName() {
        return 'Kadence Advanced Forms';
    }

    function isEnabled() {
        return $this->getOption( 'enabled' );
    }

    function isActivePlugin() {
        if ( ! function_exists( 'is_plugin_active' ) ) {
            include_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        return is_plugin_active( 'kadence-blocks/kadence-blocks.php' );
    }

    function getForms() {
        return FormListCache::posts( self::POST_TYPE );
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
 * @return FormEventKadenceForms
 */
function FormEventKadenceForms() {
    return FormEventKadenceForms::instance();
}

FormEventKadenceForms();
