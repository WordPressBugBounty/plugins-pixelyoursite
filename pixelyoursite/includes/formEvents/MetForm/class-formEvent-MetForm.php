<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * MetForm forms (Elementor widget and Form Builder) as a form trigger.
 *
 * Both kinds submit over REST and trigger 'metform/after_submit' in the
 * browser; a redirect, if set, follows after a short delay.
 */
class FormEventMetForm extends Settings implements FormEventsFactory {

    const POST_TYPE = 'metform-form';

    private static $_instance;

    public static function instance() {
        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;
    }

    public function __construct() {
        parent::__construct( 'MetForm' );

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
        return 'metform';
    }

    public function getName() {
        return 'MetForm';
    }

    function isEnabled() {
        return $this->getOption( 'enabled' );
    }

    function isActivePlugin() {
        if ( ! function_exists( 'is_plugin_active' ) ) {
            include_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        return is_plugin_active( 'metform/metform.php' );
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
 * @return FormEventMetForm
 */
function FormEventMetForm() {
    return FormEventMetForm::instance();
}

FormEventMetForm();
