<?php

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

function buildAdminUrl( $page, $tab = '', $action = '', $extra = array() ) {

    $args = array( 'page' => $page );

    if ( $tab ) {
        $args['tab'] = $tab;
    }

    if ( $action ) {
        $args['action'] = $action;
    }

    $args = array_merge( $args, $extra );

    return add_query_arg( $args, admin_url( 'admin.php' ) );

}

function getCurrentAdminPage() {
    if(!empty($_GET['page'])) {
        return sanitize_text_field($_GET['page']);
    }
    return '';

}

function getCurrentAdminTab() {
    if(!empty( $_GET['tab'] ) ) {
        return sanitize_text_field($_GET['tab']);
    }
    return 'general';
}

function getCurrentAdminAction() {
    if(!empty( $_GET['action'] ) ) {
        return sanitize_text_field($_GET['action']);
    }
    return '';
}

function getAdminPrimaryNavTabs() {

    $tabs = array(
        'general' => array(
            'url'  => buildAdminUrl( 'pixelyoursite' ),
            'name' => 'Dashboard',
        ),
        'events'  => array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'events' ),
            'name' => 'Events',
        ),
    );

    if ( isWooCommerceActive() ) {

        $tabs['woo'] = array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'woo' ),
            'name' => 'WooCommerce',
        );

    }

    if ( isEddActive() ) {

        $tabs['edd'] = array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'edd' ),
            'name' => 'EasyDigitalDownloads',
        );

    }
    if ( isWcfActive() ) {

        $tabs['wcf'] = array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'wcf' ),
            'name' => 'CartFlows',
        );

    }
    $tabs[ 'head_footer' ] = array(
        'url'  => buildAdminUrl( 'pixelyoursite', 'head_footer' ),
        'name' => 'Head & Footer',
    );
    $tabs['gdpr'] = array(
        'url'  => buildAdminUrl( 'pixelyoursite', 'gdpr' ),
        'name' => 'Consent',
    );

    return $tabs;

}

function getAdminSecondaryNavTabs() {

    $tabs = array(
        'facebook_settings' => array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'facebook_settings' ),
            'name' => 'Meta Settings',
            'pos' => 5,
            'icon' => PYS_FREE_URL . '/dist/images/meta-logo.svg'
        ),
        'google_tags_settings'   => array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'google_tags_settings' ),
            'name' => 'Google Tags Settings',
            'pos' => 10,
            'icon' => PYS_FREE_URL . '/dist/images/google-tags-logo.svg'
        ),
        'gtm_tags_settings'   => array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'gtm_tags_settings' ),
            'name' => 'GTM Tag Settings',
            'pos' => 15,
            'icon' => PYS_FREE_URL . '/dist/images/gtm-logo.svg'
        ),
    );

    $tabs = apply_filters( 'pys_admin_secondary_nav_tabs', $tabs );

    $tabs['superpack_settings'] = array(
        'url'  => buildAdminUrl( 'pixelyoursite', 'superpack_settings' ),
        'name' => 'Super Pack Settings',
        'pos' => 30,
        'icon' => PYS_FREE_URL . '/dist/images/superpack-logo.svg'
    );

    $tabs['hooks'] = array(
        'url'  => buildAdminUrl( 'pixelyoursite', 'hooks' ),
        'name' => 'Filter & Hook List',
        'pos' => 50,
        'icon' => PYS_FREE_URL . '/dist/images/filter-icon.svg'
    );
    // logs can contain customer data
    if ( current_user_can( 'manage_pys_data_export' ) ) {
        $tabs['logs'] = array(
            'url'  => buildAdminUrl( 'pixelyoursite', 'logs' ),
            'name' => 'Logs',
            'pos' => 60,
            'icon' => PYS_FREE_URL . '/dist/images/logs-icon.svg'
        );
    }


    uasort($tabs,function ($first,$second){
        $firstIndex = isset($first['pos']) ? $first['pos'] : 30;
        $secondIndex = isset($second['pos']) ? $second['pos'] : 30;
        return $firstIndex - $secondIndex;
    });

    return $tabs;

}

function cardCollapseBtn($attr = "", $icon = "icon-shevron-down") {
    echo '<span class="card-collapse" '.$attr.'><i class="' . esc_attr( $icon ) . '" aria-hidden="true"></i></span>';
}

function cardCollapseSettings() {
    ?>
    <span class="card-collapse">
        <?php include PYS_FREE_VIEW_PATH . '/UI/properties-button-off.php'; ?>
    </span>
    <?php
}

/**
 * @param string   $key
 * @param Settings $settings
 */
function renderCollapseTargetAttributes( $key, $settings ) {
    echo 'class="pys_' . $settings->getSlug() . '_' . esc_attr( $key ) . '_panel"';
}

/**
 * Sync the plugin capabilities with the role lists stored in settings.
 * Scoped capabilities are always limited to roles holding general access.
 */
function manageAdminPermissions() {
    global $wp_roles;

    $admin_roles   = normalizePermissionRoles( PYS()->getOption( 'admin_permissions', array( 'administrator' ) ) );
    $reports_roles = normalizePermissionRoles( PYS()->getOption( 'woo_edd_reports_permissions', array( 'administrator' ) ) );
    $export_roles  = normalizePermissionRoles( PYS()->getOption( 'woo_edd_export_permissions', array( 'administrator' ) ) );

    $capabilities = array(
        'manage_pys'             => $admin_roles,
        'manage_pys_reports'     => array_intersect( $reports_roles, $admin_roles ),
        'manage_pys_data_export' => array_intersect( $export_roles, $admin_roles ),
    );

    foreach ( $wp_roles->roles as $role => $options ) {
        foreach ( $capabilities as $capability => $allowed_roles ) {
            syncRoleCapability( $role, $capability, in_array( $role, $allowed_roles ) );
        }
    }
}

/**
 * Read a stored role list defensively: administrators always keep access,
 * and a value that is not a list of role slugs counts as "administrators only".
 * The settings page already saves the lists this way; this covers a value
 * that reached the database by another road.
 *
 * @param mixed $roles Stored option value.
 *
 * @return array
 */
function normalizePermissionRoles( $roles ) {

    $roles = is_array( $roles ) ? array_values( array_filter( $roles, 'is_string' ) ) : array();

    if ( ! in_array( 'administrator', $roles, true ) ) {
        $roles[] = 'administrator';
    }

    return $roles;
}

/**
 * Grant or revoke a capability only when the role state actually changes,
 * since add_cap()/remove_cap() rewrite the whole roles option.
 *
 * @param string $role       Role slug.
 * @param string $capability Capability name.
 * @param bool   $granted    Should the role hold the capability?
 */
function syncRoleCapability( $role, $capability, $granted ) {
    global $wp_roles;

    $has_capability = ! empty( $wp_roles->roles[ $role ]['capabilities'][ $capability ] );

    if ( $granted === $has_capability ) {
        return;
    }

    if ( $granted ) {
        $wp_roles->add_cap( $role, $capability );
    } else {
        $wp_roles->remove_cap( $role, $capability );
    }
}


function renderExternalHelpIcon( $url ) {
    ?>

    <a class="btn btn-link" target="_blank" href="<?php echo esc_url( $url ); ?>">
        <i class="fa fa-info-circle" aria-hidden="true"></i>
    </a>

    <?php
}

function purgeCache() {

    if ( function_exists( 'w3tc_pgcache_flush' ) ) {    // W3 Total Cache

        w3tc_pgcache_flush();

    } elseif ( function_exists( 'wp_cache_clean_cache' ) ) {    // WP Super Cache
        global $file_prefix, $supercachedir;

        if ( empty( $supercachedir ) && function_exists( 'get_supercache_dir' ) ) {
            $supercachedir = get_supercache_dir();
        }

        wp_cache_clean_cache( $file_prefix );

    } elseif ( class_exists( 'WpeCommon' ) ) {

        if ( method_exists( 'WpeCommon', 'purge_memcached' ) ) {
            \WpeCommon::purge_memcached();
        }

        //	    if ( method_exists( 'WpeCommon', 'clear_maxcdn_cache' ) ) {
        //		    \WpeCommon::clear_maxcdn_cache();
        //	    }

        if ( method_exists( 'WpeCommon', 'purge_varnish_cache' ) ) {
            \WpeCommon::purge_varnish_cache();
        }

    } elseif ( method_exists( 'WpFastestCache', 'deleteCache' ) ) {
        global $wp_fastest_cache;

        if ( ! empty( $wp_fastest_cache ) ) {
            $wp_fastest_cache->deleteCache();
        }

    } elseif ( function_exists( 'sg_cachepress_purge_cache' ) ) {

        sg_cachepress_purge_cache();

    }
    if(isRealCookieBannerPluginActivated()){
        wp_rcb_invalidate_templates_cache();
    }
}

function adminIncompatibleVersionNotice( $pluginName, $minVersion ) {
    ?>

    <div class="notice notice-error">
        <p>You are using incompatible version of <?php esc_html_e( $pluginName ); ?>. PixelYourSite requires at
            least <?php esc_html_e( $pluginName ); ?> <?php echo $minVersion; ?>. Please, update to
            latest version.</p>
    </div>

    <?php
}

/**
 * Server API state of a single pixel.
 *
 * @param bool   $active True when the pixel is enabled and has an ID.
 * @param bool   $api_on The pixel's API toggle.
 * @param string $token  The pixel's token or API key.
 * @return string 'inactive', 'disabled', 'no_token' or 'ok'.
 */
function pys_server_api_pixel_state( $active, $api_on, $token ) {
    if ( ! $active ) {
        return 'inactive';
    }

    if ( ! $api_on ) {
        return 'disabled';
    }

    return trim( (string) $token ) === '' ? 'no_token' : 'ok';
}

/**
 * Tags with a server API and how the warnings name the API.
 *
 * @return array
 */
function pys_server_api_platforms() {
    return array(
        'facebook' => array(
            'api'     => 'Conversion API',
            'section' => 'Meta Conversion API',
            'token'   => 'Conversion API token',
        ),
        'openai'   => array(
            'api'     => 'OpenAI Conversions API',
            'section' => 'OpenAI Conversions API',
            'token'   => 'OpenAI Conversions API key',
        ),
    );
}

/**
 * Video linked from the server API warnings of a tag.
 *
 * @param string $slug
 * @param string $place 'pixel' (per-pixel warnings) or 'section' (notice under the tag heading).
 * @return string
 */
function pys_server_api_video_url( $slug, $place = 'pixel' ) {
    // Meta has its own overview video for the notice under the heading.
    if ( 'facebook' === $slug && 'section' === $place ) {
        return 'https://www.youtube.com/watch?v=fAwsayYLo5s';
    }

    $videos = array(
        'facebook' => 'https://www.youtube.com/watch?v=HM98mGZshvc',
        'openai'   => 'https://www.youtube.com/watch?v=m2KWGlW-8cQ',
    );

    return $videos[ $slug ] ?? '';
}

/**
 * Server API state of a tag's pixel.
 *
 * @param string $slug
 * @return string See pys_server_api_pixel_state().
 */
function pys_server_api_main_pixel_state( $slug ) {
    switch ( $slug ) {
        case 'facebook':
            $pixel = Facebook();
            break;
        case 'openai':
            $pixel = OpenAI();
            break;
        default:
            return 'inactive';
    }

    $pixel_ids = (array) $pixel->getOption( 'pixel_id' );
    $tokens = (array) $pixel->getOption( 'server_access_api_token' );

    return pys_server_api_pixel_state(
        $pixel->enabled() && ! empty( $pixel_ids[0] ),
        (bool) $pixel->getOption( 'use_server_api' ),
        reset( $tokens )
    );
}

/**
 * Does the tag's pixel lack a working server API?
 *
 * @param string $slug
 * @return bool
 */
function pys_server_api_missing( $slug ) {
    return in_array( pys_server_api_main_pixel_state( $slug ), array( 'disabled', 'no_token' ), true );
}

/**
 * "Configure the API" notice under a tag's heading.
 *
 * @param string $slug
 */
function pys_render_server_api_section_warning( $slug ) {
    $platforms = pys_server_api_platforms();

    if ( ! isset( $platforms[ $slug ] ) || ! pys_server_api_missing( $slug ) ) {
        return;
    }
    ?>
    <div class="notice notice-warning inline pys-capi-inline-warning" style="flex-basis:100%;width:100%;margin:12px 0 0;">
        <p>
            <strong>IMPORTANT:</strong> <?php echo esc_html( sprintf( 'Configure %s to improve tracking.', $platforms[ $slug ]['section'] ) ); ?>
            <a href="<?php echo esc_url( pys_server_api_video_url( $slug, 'section' ) ); ?>" target="_blank" class="link">Watch this video to learn how to do it.</a>
        </p>
    </div>
    <?php
}

/**
 * Warning triangle next to "Enable Pixel".
 *
 * @param string $slug
 * @param string $state See pys_server_api_pixel_state().
 */
function pys_render_server_api_triangle( $slug, $state ) {
    $platforms = pys_server_api_platforms();
    $hidden = in_array( $state, array( 'disabled', 'no_token' ), true ) ? '' : ' pys-capi-hidden';
    ?>
    <span class="pys-capi-warning-triangle ml-8<?php echo esc_attr( $hidden ); ?>" title="<?php echo esc_attr( sprintf( '%s is not configured for this pixel', $platforms[ $slug ]['api'] ?? '' ) ); ?>">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M12 2 L22 21 L2 21 Z" fill="#f0b849" stroke="#a8780f" stroke-width="1" stroke-linejoin="round"/>
            <rect x="11" y="9" width="2" height="6" fill="#fff"/>
            <circle cx="12" cy="18" r="1" fill="#fff"/>
        </svg>
    </span>
    <?php
}

/**
 * Per-pixel warning: 'enable' under the API toggle, 'token' under the token field.
 *
 * @param string $slug
 * @param string $kind  'enable' or 'token'.
 * @param string $state See pys_server_api_pixel_state().
 */
function pys_render_server_api_pixel_warning( $slug, $kind, $state ) {
    $platforms = pys_server_api_platforms();

    if ( ! isset( $platforms[ $slug ] ) ) {
        return;
    }

    if ( 'enable' === $kind ) {
        $text = sprintf( 'Enable %s for this pixel.', $platforms[ $slug ]['api'] );
        $shown = 'disabled' === $state;
    } else {
        $text = sprintf( 'Add the %s for this pixel.', $platforms[ $slug ]['token'] );
        $shown = 'no_token' === $state;
    }
    ?>
    <div class="notice notice-warning inline pys-capi-pixel-warning pys-capi-<?php echo esc_attr( $kind ); ?>-warning<?php echo $shown ? '' : ' pys-capi-hidden'; ?>">
        <p><?php echo esc_html( $text ); ?> <a href="<?php echo esc_url( pys_server_api_video_url( $slug ) ); ?>" target="_blank" class="link">Watch this video to learn how to do it.</a></p>
    </div>
    <?php
}

function adminRenderNotices() {


    if ( ! current_user_can( 'manage_pys' ) ) {
        return;
    }

    if ( ! wp_style_is( 'pys_notice' ) ) {
        wp_enqueue_style( 'pys_notice', PYS_FREE_URL . '/dist/styles/notice.min.css', array(), PYS_FREE_VERSION );
    }

    /**
     * Expiration notices
     */

    $now = time();
    adminRenderPageCacheMatchingNotice();
    if ( isPinterestActive( false ) && isPinterestVersionIncompatible() ) {
        adminIncompatibleVersionNotice( 'PixelYourSite Pinterest Add-On', PYS_FREE_PINTEREST_MIN_VERSION );
    } elseif ( isPinterestActive() ) {
        $expire_at = Pinterest()->getOption( 'license_expires' );

        if ( $expire_at && $now > $expire_at ) {
            adminRenderLicenseExpirationNotice( Pinterest() );
        }
    }

    if ( isBingActive( false ) && isBingVersionIncompatible() ) {
        adminIncompatibleVersionNotice( 'PixelYourSite Bing Add-On', PYS_FREE_BING_MIN_VERSION );
    } elseif ( isBingActive() ) {
        $expire_at = Bing()->getOption( 'license_expires' );

        if ( $expire_at && $now > $expire_at ) {
            adminRenderLicenseExpirationNotice( Bing() );
        }
    }

    /**
     * Pixel ID notices
     */

    $facebook_pixel_id = Facebook()->getPixelIDs() ;

    if ( Facebook()->enabled() && empty( $facebook_pixel_id ) ) {
        $no_facebook_pixels = true;
    } else {
        $no_facebook_pixels = false;
    }

    $ga_tracking_id = GA()->getPixelIDs() ;
    if ( GA()->enabled() && empty( $ga_tracking_id ) ) {
        $no_ga_pixels = true;
    } else {
        $no_ga_pixels = false;
    }
    $no_pinterest_pixels = false;
    if ( isPinterestActive() ) {
        $pinterest_pixel_id = Pinterest()->getOption( 'pixel_id' );
        $pinterest_license_status = Pinterest()->getOption( 'license_status' );
        if ( Pinterest()->enabled()
                && ! empty( $pinterest_license_status ) // license active or was active before
                && empty( $pinterest_pixel_id )){
            $no_pinterest_pixels = true;
        }
        if ( $no_facebook_pixels && $no_ga_pixels && $no_pinterest_pixels ) {
            adminRenderNoPixelsNotice();
        } else {

            if ( $no_facebook_pixels ) {
                adminRenderNoPixelNotice( Facebook() );
            }

            if ( $no_ga_pixels ) {
                adminRenderNoPixelNotice( GA() );
            }

            if ( $no_pinterest_pixels ) {
                adminRenderNoPixelNotice( Pinterest() );
            }

        }

        // show notice if licence was never activated
        if (Pinterest()->enabled() && empty($pinterest_license_status)) {
            adminRenderActivatePinterestLicence();
        }

    } else {

        if ( $no_facebook_pixels && $no_ga_pixels ) {
            adminRenderNoPixelsNotice();
        } else {

            if ( $no_facebook_pixels ) {
                adminRenderNoPixelNotice( Facebook() );
            }

            if ( $no_ga_pixels ) {
                adminRenderNoPixelNotice( GA() );
            }

        }

    }

    if ( isBingActive() ) {

        $bing_license_status = Bing()->getOption( 'license_status' );

        // show notice if licence was never activated
        if (Bing()->enabled() && empty($bing_license_status)) {
            adminRenderActivateBingLicence();
        }

    }

    /**
     * GDPR
     */
    if ( isCookieLawInfoPluginActivated() && ! PYS()->getOption( 'gdpr_ajax_enabled' ) ) {
        adminGdprAjaxNotEnabledNotice();
    }

    // 047: a banner shares choices through the WP Consent API, the integration is off.
    WpConsentApi::maybeNotice();
}

/**
 * @param Plugin|Settings $plugin
 */
function adminRenderLicenseExpirationNotice( $plugin ) {

    if ( 'pixelyoursite' == getCurrentAdminPage() ) {
        return; // do not show notice on plugin pages
    }

    $slug = $plugin->getSlug();
    $user_id = get_current_user_id();

    // show only if never dismissed or dismissed more than a week ago
    $meta_key = 'pys_' . $slug . '_expiration_notice_dismissed_at';
    $dismissed_at = get_option( $meta_key );
    if ( $dismissed_at ) {

        if ( is_array( $dismissed_at ) ) {
            $dismissed_at = reset( $dismissed_at );
        }

        $week_ago = time() - WEEK_IN_SECONDS;

        if ( $week_ago < $dismissed_at ) {
            return;
        }

    }

    $license_key = $plugin->getOption( 'license_key' );

    ?>

    <div class="notice notice-error is-dismissible pys_<?php echo esc_attr( $slug ); ?>_expiration_notice">
        <p><strong>Your <?php echo $plugin->getPluginName(); ?> license key is expired</strong>, so you no longer get any updates. Don't miss our
            latest improvements and make sure that everything works smoothly.</p>
        <p>If you renewed your license but you still see this message, click on the "<a href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite_licenses' ) ); ?>">Reactivate License</a>" button.</p>
        <p class="mb-0"><a href="https://www.pixelyoursite.com/checkout-2?edd_license_key=<?php echo esc_attr(
                $license_key ); ?>&utm_campaign=admin&utm_source=licenses&utm_medium=renew" target="_blank"><strong>Click here to renew your license now</strong></a></p>
    </div>

    <script type="application/javascript">
        jQuery(document).on('click', '.pys_<?php echo esc_attr( $slug ); ?>_expiration_notice .notice-dismiss', function () {

            jQuery.ajax({
                url: ajaxurl,
                data: {
                    action: 'pys_notice_dismiss',
                    nonce: '<?php echo esc_attr( wp_create_nonce( 'pys_notice_dismiss' ) ); ?>',
                    user_id: '<?php echo esc_attr( $user_id ); ?>',
                    addon_slug: '<?php echo esc_attr( $slug ); ?>',
                    meta_key: 'expiration_notice'
                }
            })

        })
    </script>

    <?php
}

/**
 * Data admin.js needs to detect the cookie domain, for wp_localize_script().
 *
 * Detection is asked for only while nothing else answers: the option is
 * empty, no filter is set, and the site wants subdomain cookies at all. With
 * the option off host-only is the answer and there is nothing to detect.
 *
 * @return array
 */
function pys_cookie_domain_detect_data() {
    $wanted = pys_cookie_domain_track_subdomains()
        && '' === pys_cookie_domain_setting()
        && ! has_filter( 'pys_cookie_domain_override' );

    return array(
        'detect' => $wanted ? '1' : '',
        'nonce'  => wp_create_nonce( 'pys_save_cookie_domain' ),
        'action' => 'pys_save_cookie_domain',
    );
}

/**
 * Store the cookie domain an administrator's browser just verified.
 *
 * Posted by admin.js (detectCookieDomain()) after it ran the same probe
 * public.js runs. The value is validated by pys_cookie_domain_accept_detected():
 * it must cover the host this request arrived on, and an existing value is
 * never overwritten. Nothing here trusts the browser beyond that — the
 * capability is the real gate, and this is the same person who can type any
 * value into the settings page.
 */
add_action( 'wp_ajax_pys_save_cookie_domain', 'PixelYourSite\pysSaveCookieDomainHandler' );
function pysSaveCookieDomainHandler() {

    if ( empty( $_REQUEST['nonce'] ) || ! wp_verify_nonce( sanitize_text_field( wp_unslash( $_REQUEST['nonce'] ) ), 'pys_save_cookie_domain' ) ) {
        wp_send_json_error( 'bad nonce', 403 );
    }

    if ( ! current_user_can( 'manage_pys' ) ) {
        wp_send_json_error( 'forbidden', 403 );
    }

    $detected = isset( $_REQUEST['domain'] ) ? sanitize_text_field( wp_unslash( $_REQUEST['domain'] ) ) : '';
    $accepted = pys_cookie_domain_accept_detected(
        $detected,
        pys_cookie_domain_request_host(),
        pys_cookie_domain_setting()
    );

    if ( '' === $accepted ) {
        wp_send_json_success( array( 'stored' => false ) );
    }

    PYS()->updateOptions( array( PYS_COOKIE_DOMAIN_OPTION => $accepted ) );

    wp_send_json_success( array( 'stored' => true, 'domain' => $accepted ) );
}

add_action( 'wp_ajax_pys_notice_dismiss', 'PixelYourSite\adminNoticeDismissHandler' );
function adminNoticeDismissHandler() {

    if ( empty( $_REQUEST['nonce'] ) || ! wp_verify_nonce( $_REQUEST['nonce'], 'pys_notice_dismiss' ) ) {
        return;
    }

    // Only users who see PixelYourSite notices may dismiss them.
    if ( ! current_user_can( 'manage_pys' ) || empty( $_REQUEST['addon_slug'] ) || empty( $_REQUEST['meta_key'] ) ) {
        return;
    }

    // save time when notice was dismissed (site-wide option in the free plugin)
    $meta_key = 'pys_' . sanitize_key( wp_unslash( $_REQUEST['addon_slug'] ) ) . '_' . sanitize_key( wp_unslash( $_REQUEST['meta_key'] ) ) . '_dismissed_at';
    update_option( $meta_key, time() );

}

/**
 * True when a known page-cache plugin/feature is active.
 */
function pys_page_cache_detected() {
    return defined( 'WP_ROCKET_VERSION' )
        || defined( 'WPCACHEHOME' )
        || defined( 'LSCWP_V' )
        || defined( 'W3TC' )
        || function_exists( 'wp_cache_is_enabled' );
}

/**
 * True when Advanced Matching is enabled on the Facebook pixel.
 */
function pys_any_advanced_matching_enabled() {
    return ( Facebook()->enabled() && Facebook()->getOption( 'advanced_matching_enabled' ) )
        || ( OpenAI()->enabled() && OpenAI()->getOption( 'advanced_matching_enabled' ) );
}

function adminRenderPageCacheMatchingNotice() {

    if ( ! isset( $_GET['page'] ) || strpos( $_GET['page'], 'pixelyoursite' ) !== 0 ) {
        return;
    }

    if ( ! pys_page_cache_detected() ) {
        return;
    }

    if ( PYS()->getOption( 'fetch_user_data_via_rest' ) ) {
        return;
    }

    if ( ! pys_any_advanced_matching_enabled() ) {
        return;
    }

    $user_id = get_current_user_id();

    // permanent dismissal; adminNoticeDismissHandler() stores it with update_option()
    $meta_key = 'pys_page_cache_matching_dismissed_at';
    $dismissed_at = get_option( $meta_key );
    if ( $dismissed_at ) {
        return;
    }

    ?>

    <div class="notice notice-info is-dismissible pys_page_cache_matching_notice pys-notice">
        <p>
            <?php _e(
                'A page cache is active. Advanced Matching for visitors who are not logged in is handled in the '
                . 'browser and is cache-safe. If your cache also serves cached pages to logged-in visitors, enable '
                . '&ldquo;Fetch visitor data via REST API&rdquo; in PixelYourSite settings so their profile data is '
                . 'not shared between accounts.',
                'pys'
            ); ?>
        </p>
    </div>

    <script type="application/javascript">
        jQuery(document).on('click', '.pys_page_cache_matching_notice .notice-dismiss', function () {

            jQuery.ajax({
                url: ajaxurl,
                data: {
                    action: 'pys_notice_dismiss',
                    nonce: '<?php echo esc_attr( wp_create_nonce( 'pys_notice_dismiss' ) ); ?>',
                    user_id: '<?php echo esc_attr( $user_id ); ?>',
                    addon_slug: 'page_cache',
                    meta_key: 'matching'
                }
            })

        })
    </script>

    <?php
}

function adminRenderActivatePinterestLicence() {

    if ( 'pixelyoursite_licenses' == getCurrentAdminPage() ) {
        return; // do not show notice licenses page
    }

    ?>

    <div class="notice notice-error">
        <p>Activate your Pinterest add-on license: <a href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite_licenses' ) ); ?>">click here</a>.</p>
    </div>

    <?php
}

function adminRenderActivateBingLicence() {

    if ( 'pixelyoursite_licenses' == getCurrentAdminPage() ) {
        return; // do not show notice licenses page
    }

    ?>

    <div class="notice notice-error">
        <p>Activate your PixelYourSite Microsoft UET (Bing) add-on license: <a href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite_licenses' ) ); ?>">click here</a>.</p>
    </div>

    <?php
}

function adminRenderNoPixelsNotice() {

    if ( 'pixelyoursite' == getCurrentAdminPage() ) {
        return; // do not show notice on plugin pages
    }

    $user_id = get_current_user_id();

    // do not show dismissed notice
    $meta_key = 'pys_core_no_pixels_dismissed_at';
    $dismissed_at = get_option( $meta_key );
    if ( $dismissed_at ) {
        return;
    }

    ?>

    <div class="notice notice-warning is-dismissible pys_core_no_pixels_notice">
        <p>You have no pixel configured with PixelYourSite. You can add the Meta Pixel (formerly Facebook Pixel), Google Analytics or the
            Pinterest Tag. <a href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite' ) ); ?>">Start tracking
                everything now</a></p>
    </div>

    <script type="application/javascript">
        jQuery(document).on('click', '.pys_core_no_pixels_notice .notice-dismiss', function () {

            jQuery.ajax({
                url: ajaxurl,
                data: {
                    action: 'pys_notice_dismiss',
                    nonce: '<?php echo esc_attr( wp_create_nonce( 'pys_notice_dismiss' ) ); ?>',
                    user_id: '<?php echo esc_attr( $user_id ); ?>',
                    addon_slug: 'core',
                    meta_key: 'no_pixels'
                }
            })

        })
    </script>

    <?php
}


/**
 * @param Plugin|Settings $plugin
 */
function adminRenderNoPixelNotice( $plugin ) {

    if ( 'pixelyoursite' == getCurrentAdminPage() ) {
        return; // do not show notice on plugin pages
    }

    $slug = $plugin->getSlug();
    $user_id = get_current_user_id();

    // do not show dismissed notice
    $meta_key = 'pys_' . $slug . '_no_pixel_dismissed_at';
    $dismissed_at = get_option( $meta_key );
    if ( $dismissed_at ) {
        return;
    }

    ?>

    <div class="notice notice-warning is-dismissible pys_<?php echo esc_attr( $slug ); ?>_no_pixel_notice">
        <?php if ( $slug == 'facebook' ) : ?>

            <p>Add your Meta Pixel (formerly Facebook Pixel) ID and start tracking everything with PixelYourSite. <a
                        href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite' ) ); ?>">Click Here</a></p>

        <?php elseif ( $slug == 'ga' && ( isWooCommerceActive() || isEddActive() ) ) : ?>

            <p>Add your Google Analytics tracking ID inside PixelYourSite and start tracking everything. Enhanced
                Ecommerce is fully supported for WooCommerce or Easy Digital Downloads. <a
                        href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite' ) ); ?>">Click Here</a></p>

            <p>(If you use another Google Analytics plugin, disable it in order to avoid conflicts)</p>

        <?php elseif ( $slug == 'ga' && ! isWooCommerceActive() && ! isEddActive() ) : ?>

            <p>Add your Google Analytics ID inside PixelYourSite and start tracking everything. <a
                        href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite' ) ); ?>">Click Here</a></p>

            <p>(If you use another Google Analytics plugin, disable it in order to avoid conflicts)</p>

        <?php elseif ( $slug == 'pinterest' ) : ?>

            <p>Add your Pinterest pixel ID and start tracking everything with PixelYourSite. <a
                        href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite' ) ); ?>">Click Here</a></p>

        <?php endif; ?>
    </div>

    <script type="application/javascript">
        jQuery(document).on('click', '.pys_<?php echo esc_attr( $slug ); ?>_no_pixel_notice .notice-dismiss', function () {

            jQuery.ajax({
                url: ajaxurl,
                data: {
                    action: 'pys_notice_dismiss',
                    nonce: '<?php echo esc_attr( wp_create_nonce( 'pys_notice_dismiss' ) ); ?>',
                    user_id: '<?php echo esc_attr( $user_id ); ?>',
                    addon_slug: '<?php echo esc_attr( $slug ); ?>',
                    meta_key: 'no_pixel'
                }
            })

        })
    </script>

    <?php
}

function renderDummyTextInput( $placeholder = '' , $type = 'standard' ) {
    $classes = array(
        "input-$type",
        "disabled"
    );
    $classes = implode( ' ', $classes );
    ?>

    <input type="text" disabled placeholder="<?php esc_html_e( $placeholder ); ?>" class="<?php echo esc_attr( $classes ); ?>">

    <?php
}
function renderDummyTextAreaInput( $placeholder = '' ) {
    ?>

    <textarea type="text" disabled placeholder="<?php esc_html_e( $placeholder ); ?>" class="textarea-standard disabled">
    </textarea>

    <?php
}
function renderDummyNumberInput($default = 0) {
    ?>
    <div class="input-number-wrapper dummy-number-input">
        <button class="decrease"><i class="icon-minus"></i></button>
        <input type="number" disabled="disabled" min="0" max="100" value="<?=$default?>">
        <button class="increase"><i class="icon-plus"></i></button>
    </div>
    <?php
}

function renderDummyConditionalNumberPage($default = '=')
{
    ?>
    <div class="select-short-wrap">
        <select class="select-short"
                disabled="disabled"
                autocomplete="off">
                <option disabled="disabled" selected value="<?php echo esc_attr( $default ); ?>" ><?php echo esc_attr( $default ); ?></option>
        </select>
    </div>

    <?php
}

function renderDummyNumberInputPercent( $default = 0 ) {

    ?>
    <div class="input-number-wrapper input-number-wrapper-percent">
        <button class="decrease"><i class="icon-minus"></i></button>
        <input disabled="disabled" type="number" value="<?= $default ?>" min="0" max="100">
        <button class="increase"><i class="icon-plus"></i></button>
    </div>

    <?php

}

function renderDummySwitcher($isEnable = false, $type = 'secondary') {
    $attr = $isEnable ? " checked='checked'" : "";
    $classes = array( "$type-switch");
    if ( $type === 'secondary' ) {
        $input_class = 'custom-switch-input';
        $label_class = 'custom-switch-btn';
    }
    $classes = implode( ' ', $classes );
    ?>

    <div class="<?php echo esc_attr( $classes ); ?>">
        <input type="checkbox" value="1" <?=$attr?> disabled="disabled" class="custom-switch-input custom-switch-input">
        <label class="<?php echo esc_attr( $label_class ); ?>"></label>
    </div>

    <?php
}

function renderDummyCheckbox( $label) {

    $id = 'dummy-'.random_int( 1, 1000000 );
    ?>
    <div class="small-checkbox d-flex align-items-center justify-content-between custom-checkbox-badge">
        <input type="checkbox" id="<?php echo $id;?>" value="1"
               class="small-control-input" disabled="disabled">
        <label class="small-control small-checkbox-label" for="<?php echo esc_attr( $id ); ?>">
            <span class="small-control-indicator"><i class="icon-check"></i></span>
            <span class="small-control-description"><?php echo wp_kses_post( $label ); ?></span>
        </label>
    </div>

    <?php
}

function renderDummyRadioInput( $label, $checked = false ) {
    $id = 'dummy-radio-'.random_int( 1, 1000000 );
    ?>
        <div class="radio-standard">
            <input type="radio"
                disabled="disabled"
                class="custom-control-input"
                id="<?php echo esc_attr( $id ); ?>"
				<?php checked( $checked ); ?> />
            <label class="standard-control radio-checkbox-label" for="<?php echo esc_attr( $id ); ?>">
                <span class="standard-control-indicator"></span>
                <span class="standard-control-description"><?php echo wp_kses_post( $label ); ?></span>
            </label>
        </div>
    <?php
}

function renderDummyTagsFields( $tags = array() ) {
    ?>

    <select class="form-control pys-tags-pysselect2" disabled="disabled" style="width: 100%;" multiple>

        <?php foreach ( $tags as $tag ) : ?>
            <option value="<?php echo esc_attr( $tag ); ?>" selected>
                <?php echo esc_attr( $tag ); ?>
            </option>
        <?php endforeach; ?>

    </select>

    <?php
}

function renderDummySelectInput( $value, $full_width = false ) {

    $attr_width = $full_width ? 'width: 100%;max-width: 100%;' : '';

    ?>
    <div class="select-standard-wrap">
        <select class="select-standard pys_number_page_visit_triggers" name="" disabled="disabled" autocomplete="off" style="width: 100%;">
            <option value="" disabled selected><?php esc_html_e( $value ); ?></option>
        </select>
    </div>

    <?php
}

function renderDummyGoogleAdsConversionLabelInputs() {

?>
        <div class="conversion-labels">
            <p class="primary_heading mb-8">Add conversion label</p>

                <div class="conversion-label">
                    <?php renderDummyTextInput( 'Enter conversion label', 'short' ); ?>
                </div>
        </div>

    <?php
}

function renderProBadge( $url = null,$label = "PRO Feature" ) {

    if ( ! $url ) {
        $url = 'https://www.pixelyoursite.com/';
    }

    $url = untrailingslashit( $url ) . '/?utm_source=pys-free-plugin&utm_medium=pro-badge&utm_campaign=pro-feature';

    echo '&nbsp;<a href="' . esc_url( $url ) . '" target="_blank" class="badge badge-pill badge-pro">'.$label.' <i class="fa fa-external-link" aria-hidden="true"></i></a>';
}

function renderEventSetupToolBadge( $label = 'Event Setup Tool' ) {

    $url = 'https://www.pixelyoursite.com/docs/event-setup-tool-guide?utm_source=pys-free-plugin&utm_medium=EST-badge&utm_campaign=EST-badge';

    echo '&nbsp;<a href="' . esc_url( $url ) . '" target="_blank" class="badge badge-pill badge-pro">'
        . esc_html( $label ) . ' <i class="fa fa-external-link" aria-hidden="true"></i></a>';
}


function renderCogBadge( $label = "You need this plugin" ) {

	$url = 'https://www.pixelyoursite.com/plugins/woocommerce-cost-of-goods';

	echo '&nbsp;<a href="' . esc_url( $url ) . '" target="_blank" class="badge badge-pill badge-pro">'.$label.' <i class="fa fa-external-link" aria-hidden="true"></i></a>';
}

function renderSpBadge() {
    echo '&nbsp;<a href="https://www.pixelyoursite.com/plugins/pixelyoursite-professional/the-super-pack?utm_source=pixelyoursite-free-plugin&utm_medium=plugin&utm_campaign=free-plugin-super-pack" target="_blank" class="badge badge-pill badge-pro">PRO Feature</a>';
}

function renderHfBadge() {
    echo '&nbsp;<a href="https://www.pixelyoursite.com/head-footer-scripts?utm_source=pixelyoursite-free-plugin&utm_medium=plugin&utm_campaign=free-plugin-head-footer" target="_blank" class="badge badge-pill badge-pro">PRO Feature</i></a>';
}

function addMetaTagFields($pixel,$url) { ?>
    <div class="mb-16 pt-20">
        <h4 class="primary_heading mb-4">Verify your domain:</h4>
        <?php
        $pixel->render_text_input_array_item( 'verify_meta_tag', 'Add the verification meta-tag there' );
        ?>
        <?php if ( !empty( $url ) ) : ?>
            <div class="mt-4"><a href="<?= $url ?>" target="_blank" class="link link-small">Learn how to verify your
                    domain</a></div>
        <?php endif; ?>
    </div>

    <div class="mb-20">
        <?php
        $metaTags = (array) $pixel->getOption( 'verify_meta_tag' );
        foreach ( $metaTags as $index => $val ) :
            if ( $index == 0 ) continue; ?>

            <div class="meta-block d-flex align-items-center mb-20">
                <div class="flex-1">
                    <?php
                    $pixel->render_text_input_array_item( 'verify_meta_tag', 'Add the verification meta-tag there', $index );
                    ?>
                </div>

                <div class="ml-8 d-flex align-items-center">
                    <?php include PYS_FREE_VIEW_PATH . '/UI/button-remove-meta-row.php'; ?>
                </div>
            </div>
        <?php
        endforeach;
        ?>

        <div class="line mb-24"></div>

        <div class="row" id="pys_add_<?= $pixel->getSlug() ?>_meta_tag_button_row">
            <button class="btn btn-primary btn-primary-type2" type="button"
                    id="pys_add_<?= $pixel->getSlug() ?>_meta_tag">
                Add another verification meta-tag
            </button>
            <script>
                jQuery( document ).ready( function ( $ ) {
                    $( '#pys_add_<?=$pixel->getSlug()?>_meta_tag' ).click( function ( e ) {
                        e.preventDefault();
                        let newField = '<div class="meta-block d-flex align-items-center mb-20"><div class="flex-1">' +
                            '<input type="text" placeholder="Add the verification meta-tag there" name="pys[<?=$pixel->getSlug()?>][verify_meta_tag][]" value="" placeholder="" class="input-standard">' +
                            '</div>' +
                            '<div class="ml-8 d-flex align-items-center">' +
                            '<button type="button" class="btn button-remove-row remove-meta-row"><i class="icon-delete" aria-hidden="true"></i></button>' +
                            '</div></div>';
                        let $row = $( newField )
                            .insertBefore( '#pys_add_<?=$pixel->getSlug()?>_meta_tag_button_row' )
                    } );
                } );
            </script>
        </div>
    </div>
<?php }


function isGaV4($tag) {
    if (is_array($tag)) {
        foreach ($tag as $t) {
            if (!is_string($t)) {
                return false;
            }
            if (strpos($t, 'G') === 0) {
                return true;
            }
        }
        return false;
    } else {
        return strpos($tag, 'G') === 0;
    }
}

add_action( 'wp_ajax_get_transform_title', 'PixelYourSite\getAjaxTransformTitle' );
add_action( 'wp_ajax_nopriv_get_transform_title', 'PixelYourSite\getAjaxTransformTitle'  );

function getAjaxTransformTitle()
{
    $event = new CustomEvent();
    if(!empty($_POST['title'])) {
        wp_send_json_success( array(
            'title' => 'manual_'.$event->transformTitle($_POST['title'])
        ) );
    }else {
        wp_send_json_error("Title not found");
    }
}
function renderWarningMessage( $message ) {
    ?>

    <div class="warning-message">
        <div class="warning-icon"><i class="icon-alert-triangle"></i></div>
        <p class="message-content"> <?php echo wp_kses_post( $message ); ?></p>
    </div>

    <?php
}

/**
 * Render platform switcher with API requirement message
 *
 * @param object $platform Platform object (Facebook(), GA(), Tiktok(), Pinterest())
 * @param string $setting_key Setting key for the switcher
 * @param string $label_template Label text template (use %s for module name placeholder)
 * @param string $api_message API requirement message (optional, will use default if not provided)
 * @param callable|null $plugin_check_callback Callback function to check if required plugin is active (optional)
 * @param string $plugin_missing_message Message to display when required plugin is not active (optional)
 */
function renderPlatformSwitcher( $platform, $setting_key, $label_template, $api_message = '', $plugin_active = true ) {
    // Check if required plugin is active
    $is_disabled = !$platform->configured() || !method_exists($platform, 'isServerApiEnabled') || !$platform->isServerApiEnabled() || !$plugin_active;
    $show_warning = $is_disabled && $plugin_active;

    if ( empty( $api_message ) ) {
        $api_message = __( 'API is required.', 'pys' );
    }

    // Get module name safely
    $module_name = method_exists( $platform, 'getModuleName' ) ? $platform->getModuleName() : '';

    // Replace %s with module name in label if placeholder exists
    $label = !empty( $module_name ) && strpos( $label_template, '%s' ) !== false
            ? sprintf( $label_template, $module_name )
            : $label_template;

    // Replace %s with module name in API message if placeholder exists
    $api_message_formatted = !empty( $module_name ) && strpos( $api_message, '%s' ) !== false
            ? sprintf( $api_message, $module_name )
            : $api_message;

    // Determine which message to show
    $warning_message = '';
    if ( $show_warning && !empty( $module_name ) ) {
        $warning_message = $api_message_formatted;
    }
    ?>
    <div class="d-flex align-items-center">
        <?php renderDummySwitcher(); ?>
        <h4 class="switcher-label secondary_heading">
            <?php echo esc_html( $label ); ?>
            <?php if ( !empty( $warning_message ) ) : ?>
                <small class="text-danger">
                    (<?php echo esc_html( $warning_message ); ?>)
                </small>
            <?php endif; ?>
        </h4>
    </div>
    <?php
}
/**
 * Render platform switcher for EDD Subscriptions tracking
 *
 * @param object $platform Platform object (Facebook(), GA(), Tiktok(), Pinterest())
 */
function renderEddSubscriptionsPlatformSwitcher( $platform ) {
    renderPlatformSwitcher(
            $platform,
            'edd_track_subscriptions',
            __( '%s track subscriptions', 'pys' ),
            __( '%s API is required to track subscriptions.', 'pys' ),
            isEddRecurringActive()
    );
}

/**
 * Render platform switcher for EDD Licenses tracking
 *
 * @param object $platform Platform object (Facebook(), GA(), Tiktok(), Pinterest())
 */
function renderEddLicensesPlatformSwitcher( $platform ) {
    renderPlatformSwitcher(
            $platform,
            'edd_track_licenses',
            __( '%s track licenses', 'pys' ),
            __( '%s API is required to track licenses.', 'pys' ),
            isEddSoftwareLicensingActive()
    );
}

/**
 * Render platform switcher for WooCommerce Subscriptions tracking
 *
 * @param object $platform Platform object (Facebook(), GA(), Tiktok(), Pinterest())
 */
function renderWooSubscriptionsPlatformSwitcher( $platform ) {
    renderPlatformSwitcher(
            $platform,
            'woo_track_subscriptions',
            __( '%s track subscriptions', 'pys' ),
            __( '%s API is required to track subscriptions.', 'pys' ),
            isWooCommerceSubscriptionsActive()
    );
}

function render_info_message( $message ) {
	?>
    <div class="pys-info-message info-message-type2">
        <div class="info-icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path d="M9.99998 14C9.58577 14 9.24999 13.6642 9.25 13.25L9.25006 9.74999C9.25007 9.33577 9.58586 8.99999 10.0001 9C10.4143 9.00001 10.7501 9.3358 10.7501 9.75001L10.75 13.25C10.75 13.6642 10.4142 14 9.99998 14Z"
                      fill="#00527C"/>
                <path d="M9 7C9 6.44772 9.44772 6 10 6C10.5523 6 11 6.44772 11 7C11 7.55228 10.5523 8 10 8C9.44772 8 9 7.55228 9 7Z"
                      fill="#00527C"/>
                <path fill-rule="evenodd" clip-rule="evenodd"
                      d="M17 10C17 13.866 13.866 17 10 17C6.13401 17 3 13.866 3 10C3 6.13401 6.13401 3 10 3C13.866 3 17 6.13401 17 10ZM15.5 10C15.5 13.0376 13.0376 15.5 10 15.5C6.96243 15.5 4.5 13.0376 4.5 10C4.5 6.96243 6.96243 4.5 10 4.5C13.0376 4.5 15.5 6.96243 15.5 10Z"
                      fill="#00527C"/>
            </svg>
        </div>
        <p class="message-content"> <?php echo wp_kses_post( $message ); ?></p>
    </div>
	<?php
}
