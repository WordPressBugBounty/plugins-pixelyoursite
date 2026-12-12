<?php

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

?>

<div class="cards-wrapper cards-wrapper-style2 gap-24 logs-wrapper">
    <div class="card card-style6 card-static">
        <div class="card-header card-header-style2 d-flex justify-content-between align-items-center">
            <h4 class="secondary_heading_type2"><?php _e('General', 'pys');?></h4>
        </div>
        <div class="card-body">
            <div class="gap-24">
                 <div>
                    <div class="d-flex align-items-center mb-4">
                        <?php Facebook()->render_switcher_input( 'advanced_matching_enabled' ); ?>
                        <h4 class="switcher-label secondary_heading">Enable Advanced Matching</h4>
                    </div>
                </div>

                <div class="facebook-description">
                    <p class="text-gray pb-8">
                        <?php _e('Learn about Conversion API and Advanced Matching privacy and consent:', 'pys');?>
                        <a href="https://www.youtube.com/watch?v=PsKdCkKNeLU" target="_blank"
                           class="link">watch video</a>
                    </p>
                </div>
                <div>
                    <div class="d-flex align-items-center mb-4">
                        <?php Facebook()->render_switcher_input( 'remove_metadata' ); ?>
                        <h4 class="switcher-label secondary_heading">autoConfig: false</h4>
                    </div>
                    <p class="text-gray"><?php _e('Remove Facebook default events', 'pys');?> </p>
                </div>

                <div>
                    <div class="d-flex align-items-center">
                        <?php Facebook()->render_switcher_input( 'disable_noscript' ); ?>
                        <h4 class="switcher-label secondary_heading"> <?php _e('Disable noscript', 'pys');?> </h4>
                    </div>
                </div>

                <div>
                    <div class="d-flex align-items-center mb-4">
                        <?php Facebook()->render_switcher_input( 'first_request_cookies' ); ?>
                        <h4 class="switcher-label secondary_heading"><?php _e('Write _fbp and _fbc on the first page view', 'pys');?></h4>
                    </div>
                    <p class="text-gray"><?php _e('The server sets these cookies in the page response, so forms and scripts that read them while the page loads (hidden form fields, for example) get them on a visitor\'s first visit too. When "Track domains and subdomains together" is ON, the cookie domain must be known (see Cookie domain in the general settings). Do not enable it if a full-page cache stores Set-Cookie headers together with the page.', 'pys');?></p>
                </div>
            </div>
        </div>
    </div>
    <div class="card card-style6 card-static">
        <div class="card-header card-header-style2 d-flex justify-content-between align-items-center">
            <h4 class="secondary_heading_type2"><?php _e('Sensitive Data', 'pys');?></h4>
        </div>
        <div class="card-body">
            <div class="gap-24">
                <div>
                    <p class="mb-8">
                        <?php _e('Meta restricts the data websites can send about health, financial and other sensitive topics. Use this option to stop event parameters that could reveal such information. These settings apply to Meta Pixel and CAPI events. To disable parameters for all tags, use the default parameter controls.', 'pys');?>
                    </p>
                    <div class="d-flex align-items-center justify-content-between pro-feature-container">
                        <p><?php _e('To replace the standard WooCommerce AddToCart or Purchase events with custom events, you’ll need the Pro version, as this functionality is only available on the Events Page in Pro.', 'pys');?></p>
                        <?php renderProBadge(); ?>
                    </div>
                </div>

                <div>
                    <div class="d-flex align-items-center mb-4">
                        <?php Facebook()->render_switcher_input( 'enabled_medical' ); ?>
                        <h4 class="switcher-label"><?php _e('Don\'t track sensitive parameters', 'pys');?></h4>
                    </div>
                    <p class="text-gray"><?php _e('The selection below is a starting list. It does nothing until you turn this on.', 'pys');?></p>
                </div>

                <div>
                    <h4 class="primary_heading mb-4"><?php _e('Don\'t track these parameters for the Meta pixel and CAPI events:', 'pys');?></h4>
                    <?php Facebook()->render_multi_select_input('do_not_track_medical_param', getAllMetaEventParamName()); ?>
                    <p class="text-gray mt-8"><?php _e('Always sent: value, currency, num_items, content_ids, content_type, contents. Meta needs them to count the event, and dynamic ads and catalog matching need them.', 'pys');?></p>
                    <p class="text-gray mt-8"><?php _e('This option removes event parameters. It does not change the page URL that Meta\'s pixel collects by itself.', 'pys');?></p>
                    <p class="text-gray mt-8"><?php _e('If you want to disable parameters for all tags, use the default options from the plugin\'s main page, or from the WooCommerce and EDD pages.', 'pys');?></p>
                </div>

                <div>
                    <div class="d-flex align-items-center mb-4">
                        <?php Facebook()->render_switcher_input( 'disable_search_pages' ); ?>
                        <h4 class="switcher-label"><?php _e('Don\'t track search pages', 'pys');?></h4>
                    </div>
                    <p class="text-gray"><?php _e('Stops all Meta Pixel and CAPI events on WordPress search pages and on the search result URLs of common search plugins and themes, so search terms in the URL never reach Meta. Other tags are not affected. Works only when "Don\'t track sensitive parameters" is on.', 'pys');?></p>
                </div>

                <div>
                    <h4 class="primary_heading mb-4"><?php _e('Extra search page patterns', 'pys');?></h4>
                    <?php Facebook()->render_text_area_input( 'sensitive_search_patterns', __( 'One per line: a query parameter name (term), or the start of a page path (/catalogue/search*). * is a wildcard.', 'pys' ) ); ?>
                    <p class="text-gray mt-8"><?php _e('Add the search URLs of your own theme or plugin if they are not detected. A query parameter counts only when it has a value; a path matches pages whose path starts with it. Plain text, no regular expressions. Live search while typing does not change the page URL, so it needs nothing here.', 'pys');?></p>
                    <p class="text-gray mt-8"><?php _e('On a site installed in a subfolder, start the path with that folder (/blog/catalogue/search).', 'pys');?> <?php _e('FacetWP, WP Grid Builder and Search & Filter name the parameter after your own facet or field (for example _keywords): add that name here.', 'pys');?> <?php _e('After you change these options, clear your page cache.', 'pys');?></p>
                </div>
            </div>
        </div>
    </div>
    <div class="panel card card-style6 card-static">
        <div class="card-body text-center">
                <p class="mb-0">Fire more events and parameters and improve your ads performance.
                    <br><a class="link" href="https://www.pixelyoursite.com/facebook-pixel-plugin?utm_source=pixelyoursite-free-plugin&utm_medium=plugin&utm_campaign=free-plugin-facebook-settings"
                           target="_blank">Find more about the PRO Meta Pixel (formerly Facebook Pixel) implementation</a></p>
        </div>
    </div>
</div>

