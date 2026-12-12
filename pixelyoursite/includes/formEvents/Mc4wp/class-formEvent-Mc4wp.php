<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * Mailchimp for WordPress forms as a form trigger.
 *
 * The form reloads its page and the plugin reports the subscription there
 * through its JS API (mc4wp.forms 'subscribed'). A form with a redirect URL
 * gives the browser no signal; it is marked and counted on submit.
 */
class FormEventMc4wp extends Settings implements FormEventsFactory {

    const POST_TYPE = 'mc4wp-form';

    private static $_instance;

    public static function instance() {
        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;
    }

    public function __construct() {
        parent::__construct( 'Mc4wp' );

        $this->locateOptions(
            PYS_FREE_PATH . '/includes/formEvents/options_fields.json',
            PYS_FREE_PATH . '/includes/formEvents/options_defaults.json'
        );

        if ( $this->isActivePlugin() ) {
            add_filter( 'pys_form_event_factory', [ $this, 'register' ] );
            FormListCache::flushOnChange( self::POST_TYPE );
            add_filter( 'mc4wp_form_element_attributes', [ $this, 'markRedirectForm' ], 10, 2 );
        }
    }

    function register( $list ) {
        $list[] = $this;
        return $list;
    }

    /**
     * Marks a form that redirects after success, for the front-end tracking.
     *
     * @param array  $attributes
     * @param object $element MC4WP_Form_Element
     * @return array
     */
    public function markRedirectForm( $attributes, $element ) {
        $form = is_object( $element ) && isset( $element->form ) ? $element->form : $element;
        if ( is_object( $form ) && method_exists( $form, 'get_redirect_url' ) && '' !== (string) $form->get_redirect_url() ) {
            $attributes['data-pys-redirect'] = '1';
        }

        return $attributes;
    }

    public function getSlug() {
        return 'mc4wp';
    }

    public function getName() {
        return 'Mailchimp for WordPress';
    }

    function isEnabled() {
        return $this->getOption( 'enabled' );
    }

    function isActivePlugin() {
        if ( ! function_exists( 'is_plugin_active' ) ) {
            include_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        return is_plugin_active( 'mailchimp-for-wp/mailchimp-for-wp.php' );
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
 * @return FormEventMc4wp
 */
function FormEventMc4wp() {
    return FormEventMc4wp::instance();
}

FormEventMc4wp();
