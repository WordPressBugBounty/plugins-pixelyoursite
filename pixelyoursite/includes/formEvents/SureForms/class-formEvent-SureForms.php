<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * SureForms forms as a form trigger.
 *
 * Forms submit over REST; the plugin dispatches 'srfm_form_submission_success'
 * before any message or redirect, so the browser path covers every form.
 */
class FormEventSureForms extends Settings implements FormEventsFactory {

    const POST_TYPE = 'sureforms_form';

    private static $_instance;

    public static function instance() {
        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;
    }

    public function __construct() {
        parent::__construct( 'SureForms' );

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
        return 'sureforms';
    }

    public function getName() {
        return 'SureForms';
    }

    function isEnabled() {
        return $this->getOption( 'enabled' );
    }

    function isActivePlugin() {
        if ( ! function_exists( 'is_plugin_active' ) ) {
            include_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        return is_plugin_active( 'sureforms/sureforms.php' );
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
 * @return FormEventSureForms
 */
function FormEventSureForms() {
    return FormEventSureForms::instance();
}

FormEventSureForms();
