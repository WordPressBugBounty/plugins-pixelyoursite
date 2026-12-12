<?php
namespace PixelYourSite;

if ( !defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}

/* WP Consent API card (047), first under "Other consent plugins". */
$wca          = WpConsentApi::cardState();
$wca_detected = WpConsentApi::apiPresent();
$wca_disabled = !$wca_detected || $wca['dedicated'] !== '';
$wca_has_tag  = function ( $slug ) {
	return WpConsentApi::hasTag( $slug );
};
$wca_bing_limited = WpConsentApi::hasTag( 'bing' ) && WpConsentApi::bingSupportsApi();
$wca_tags     = array(
	'facebook'    => 'Meta Pixel',
	'ga'          => 'Google Analytics',
	'google_ads'  => 'Google Ads',
	'gtm'         => 'Google Tag Manager',
	'tiktok'      => 'TikTok',
	'pinterest'   => 'Pinterest',
	'bing'        => 'Bing',
	'reddit'      => 'Reddit',
	'openai'      => 'OpenAI',
	'awin'        => 'Awin',
	'pys_cookies' => 'PixelYourSite cookies',
	'identity'    => 'PixelYourSite identity data',
);
$wca_categories = array_combine( WpConsentApi::CATEGORIES, WpConsentApi::CATEGORIES );
?>
                <!-- WP Consent API -->
                <div class="card card-style6 consent-plugin-card">
                    <div class="card-header card-header-style2 disable-card-wrap d-flex justify-content-between align-items-center">
                        <div class="disable-card align-items-center">
                            <?php if ( !$wca_detected ) : ?>
                                <h4 class="secondary_heading_type2">WP Consent API <span class="text-danger">[not detected]</span></h4>
                            <?php else: ?>
                                <h4 class="secondary_heading_type2">WP Consent API <span class="text-success">[detected]</span></h4>
                            <?php endif; ?>
                        </div>
                        <?php cardCollapseSettings(); ?>
                    </div>
                    <div class="card-body">
                        <div class="mb-24 flex-column-24gap">
                            <p>Follow any cookie banner that shares the visitor's choice through the WP Consent API.</p>
                            <p>Tested with Complianz, WPConsent, GDPR Cookie Compliance and Pressidium. Other banners that use the WP Consent API should also work: <a href="https://wordpress.org/plugins/wp-consent-api/" class="link" target="_blank">see the list</a>.</p>
                            <p>
                                <span>Plugin: <a href="https://wordpress.org/plugins/wp-consent-api/" class="link" target="_blank">https://wordpress.org/plugins/wp-consent-api/</a></span>
                            </p>
                            <p class="text-gray">The WP Consent API keeps a visitor's choice for 30 days by default. On an opt-in site, a visitor who accepted earlier than that counts as not answered until the banner asks again.</p>
                        </div>
                        <div class="d-flex align-items-center mb-24">
                            <?php PYS()->render_switcher_input( 'gdpr_wp_consent_api_integration_enabled', false, $wca_disabled ); ?>
                            <h4 class="switcher-label secondary_heading">Enable WP Consent API integration</h4>
                        </div>

                        <?php if ( $wca['status'] ) : ?>
                            <div class="pys-wca-status mb-24 <?php echo esc_attr( $wca['status_class'] ); ?>">
                                <?php echo wp_kses_post( $wca['status'] ); ?>
                            </div>
                        <?php endif; ?>

                        <div class="mb-24">
                            <h4 class="primary_heading mb-8">Consent category per tag:</h4>
                            <p class="text-gray">The category each tag belongs to in your cookie banner. PixelYourSite cookies: session, landing page, traffic source, UTMs. PixelYourSite identity data: form data, external ID.</p>
                        </div>
                        <div class="pys-wca-grid mb-24">
                            <?php foreach ( $wca_tags as $slug => $label ) : if ( !$wca_has_tag( $slug ) ) continue; ?>
                                <div>
                                    <div class="mb-8">
                                        <label class="primary_heading"><?php echo esc_html( $label ); ?>:</label>
                                    </div>
                                    <?php PYS()->render_select_input( "gdpr_wp_consent_api_{$slug}_consent_category", $wca_categories, $wca_disabled ); ?>
                                </div>
                            <?php endforeach; ?>
                        </div>

                        <div class="line mb-24"></div>

                        <div class="mb-24">
                            <h4 class="primary_heading mb-8">When the visitor refuses:</h4>
                            <p class="text-gray">The tag is blocked. These tags can fire in a limited mode instead.</p>
                        </div>
                        <div class="mb-24">
                            <div class="d-flex align-items-center mb-8">
                                <?php PYS()->render_switcher_input( 'gdpr_wp_consent_api_limited_mode', false, $wca_disabled ); ?>
                                <h4 class="switcher-label secondary_heading"><?php echo $wca_bing_limited ? 'Fire Google and Bing tags with consent mode denied' : 'Fire Google tags with consent mode denied'; ?></h4>
                            </div>
                            <p class="text-gray pys-wca-indent">Google Consent Mode, advanced: <?php echo $wca_has_tag( 'google_ads' ) ? 'GA4 and Google Ads load' : 'GA4 loads'; ?> before consent and send<?php echo $wca_has_tag( 'google_ads' ) ? '' : 's'; ?> cookieless pings while consent is denied.<?php echo $wca_bing_limited ? ' Bing loads without advertising cookies.' : ''; ?> Off: basic, <?php echo ( $wca_has_tag( 'google_ads' ) || $wca_bing_limited ) ? 'they wait' : 'it waits'; ?> for consent.</p>
                        </div>
                        <?php if ( $wca_has_tag( 'awin' ) ) : ?>
                        <p class="text-gray mb-24">Awin follows the <a href="<?php echo esc_url( buildAdminUrl( 'pixelyoursite' ) ); ?>" class="link">Load Awin before consent</a> option in the Awin settings. It applies to every consent plugin.</p>
                        <?php endif; ?>
                        <p class="text-gray"><?php echo $wca_has_tag( 'tiktok' ) ? 'Meta, TikTok, Pinterest, Reddit, OpenAI and GTM' : 'Meta, Pinterest, Reddit, OpenAI and GTM'; ?> have no limited mode: they stay blocked.</p>
                    </div>
                </div>
