<?php

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}
class FunctionsMigrate {

    private $pys_free_version;
    private static $_instance;

    public static function instance() {

        if ( is_null( self::$_instance ) ) {
            self::$_instance = new self();
        }

        return self::$_instance;

    }

    public function __construct()
    {
        $this->pys_free_version = get_option( 'pys_core_free_version', false );

        add_action('admin_init', array($this,'maybeMigrate'), 5);
        // Runs on 'admin_init' (i.e. after 'init'), so every options group has
        // already located its defaults by the time we re-save them.
        add_action('admin_init', array($this,'maybeBackfillStoredOptions'), 20);
    }

    /**
     * Options saved before a plugin update do not contain the keys that update
     * introduced. Such keys resolve to null for any read that happens before the
     * defaults are loaded, which silently disables the features behind them
     * (external_id/pbid being the visible case). Re-save every options group once
     * per version so the stored rows always hold the full key set.
     */
    public function maybeBackfillStoredOptions() {

        if ( ( defined( 'DOING_AJAX' ) && DOING_AJAX ) || ( defined( 'DOING_CRON' ) && DOING_CRON ) ) {
            return;
        }

        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }

        // Never interfere with a settings save (adminProcessRequest, admin_init 11).
        if ( ! empty( $_POST ) ) {
            return;
        }

        if ( get_option( 'pys_free_options_backfilled_version' ) === PYS_FREE_VERSION ) {
            return;
        }

        $groups = array_merge(
            array( PYS() ),
            array_values( PYS()->getRegisteredPixels() ),
            array_values( PYS()->getRegisteredPlugins() )
        );

        foreach ( $groups as $group ) {

            if ( ! $group instanceof Settings ) {
                continue;
            }

            try {
                $group->reloadOptions();        // stored values merged over the defaults
                $group->updateOptions( array() ); // persist the merged set as is
            } catch ( \Throwable $e ) {
                error_log( 'PYS: options backfill failed for ' . $group->getSlug() . ': ' . $e->getMessage() );
            }
        }

        update_option( 'pys_free_options_backfilled_version', PYS_FREE_VERSION, false );
    }
    public function maybeMigrate() {

        if ( defined( 'DOING_AJAX' ) && DOING_AJAX ) {
            return;
        }

        if ( ! is_admin() || ! current_user_can( 'manage_options' ) ) {
            return;
        }

        $pys_free_version = get_option( 'pys_core_free_version', false );

        $migrations = [
            // Must not be higher than the release version: the runner compares with '<', so a higher key reruns on every admin page load.
            '11.4.9' => [ $this, 'migrate_11_4_9' ],
            '11.4.7' => [ $this, 'migrate_11_4_7' ],
            '11.4.4' => [ $this, 'migrate_11_4_4' ],
            '11.4.3' => [ $this, 'migrate_11_4_3' ],
            '11.4.2' => [ $this, 'migrate_11_4_2' ],
            '11.1.0' => [ $this, 'migrate_11_1_0' ],
            '10.1.1.1' => [ $this, 'migrate_10_1_1_1' ],
            '10.0.1' => [ $this, 'migrate_10_0_0' ],
            '9.6.1'  => [ $this, 'migrate_9_6_1' ],
            '9.5.6'  => [ $this, 'migrate_9_5_6' ],
            '9.5.1.1' => [$this, 'migrate_unify_custom_events' ],
            '9.0.0'  => [ $this, 'migrate_9_0_0' ],
            '7.1.0'  => [ $this, 'migrate_7_1_0_bing_defaults' ]
        ];

        foreach ($migrations as $version => $migration_function) {
            if (!$pys_free_version || version_compare($pys_free_version, $version, '<')) {
                if ($version === '9.5.1.1' && get_option('pys_custom_event_migrate_free', false)) {
                    continue;
                }
                if (is_callable($migration_function)) {
                    try {
                        $migration_function();
                        update_option('pys_core_free_version', PYS_FREE_VERSION);
                        update_option('pys_updated_at', time());
                    } catch (\Throwable $e) {
                        error_log(print_r($e, true));
                    }
                }
            }
        }
    }
    /**
     * Raw stored core options, before defaults are merged over them.
     *
     * maybeLoad() merges the defaults into whatever is stored, so getOption()
     * cannot tell "never saved" apart from "saved holding the default value".
     * The data_persistency migration below needs exactly that distinction.
     *
     * @return array|null null when this install has never stored core options.
     */
    private function getStoredCoreOptions() {
        return $this->getStoredGroupOptions( 'pys_core' );
    }

    /**
     * Cost of Goods source: a stored 'pixel_cog' becomes 'auto' (11.4.7).
     *
     * 'wc_cog' and 'auto' are left alone; nothing stored means a fresh install,
     * which already gets the 'auto' default.
     */
    protected function migrate_11_4_7() {

        $stored = $this->getStoredCoreOptions();

        if ( ! is_array( $stored ) || ! isset( $stored['woo_cog_source'] ) || 'pixel_cog' !== $stored['woo_cog_source'] ) {
            return;
        }

        PYS()->updateOptions( array( 'woo_cog_source' => 'auto' ) );
    }

    /**
     * "If a variation has no SKU of its own" (woo_content_id_variation_sku).
     *
     * The JSON default is `parent_sku`, which is exactly what every tag did
     * before this option existed (WooCommerce's get_sku() inherits the parent
     * SKU), so an existing install keeps its behaviour without any write.
     * A fresh install gets `variation_id` on every tag that has the option.
     * Fresh vs. existing is decided by the stored core options row, not by
     * guessing from other settings.
     */
    protected function migrate_11_4_4() {

        if ( null !== $this->getStoredCoreOptions() ) {
            return; // existing install: keep the legacy default
        }

        $modules = array( Facebook(), GATags(), GTM(), OpenAI() );

        foreach ( $modules as $module ) {
            if ( method_exists( $module, 'issetOption' ) && $module->issetOption( WOO_CONTENT_ID_VARIATION_SKU_KEY ) ) {
                $module->updateOptions( array( WOO_CONTENT_ID_VARIATION_SKU_KEY => 'variation_id' ) );
            }
        }
    }

    /**
     * Seed the scoped permission options from the existing plugin access list.
     * Reads raw stored options: backfilled defaults look like a deliberate choice.
     */
    protected function migrate_11_4_3() {

        $stored = $this->getStoredCoreOptions();

        // fresh install, defaults already apply
        if ( null === $stored ) {
            return;
        }

        $inherited = isset( $stored['admin_permissions'] ) && is_array( $stored['admin_permissions'] )
            ? $stored['admin_permissions']
            : array( 'administrator' );

        $options = array();

        foreach ( array( 'woo_edd_reports_permissions', 'woo_edd_export_permissions' ) as $permission_key ) {
            // an existing value always wins
            if ( ! isset( $stored[ $permission_key ] ) ) {
                $options[ $permission_key ] = $inherited;
            }
        }

        if ( empty( $options ) ) {
            return;
        }

        PYS()->updateOptions( $options );
    }

    /**
     * data_persistency now defaults to 'recent_data'.
     *
     * Under the old 'keep_data' default a stored value wins over a freshly
     * entered one, so on a shared computer the first visitor's email keeps
     * overriding every later buyer's, and that identity is what gets reported
     * to the ad platforms. New installs get the safer default; an existing
     * install keeps what it had, because flipping it silently would change the
     * data that site already reports.
     */
    protected function migrate_11_4_2() {

        $stored = $this->getStoredCoreOptions();

        // Nothing stored means a fresh install: let it take the new default.
        if ( null === $stored ) {
            return;
        }

        // An existing choice - default or deliberate - is left untouched.
        if ( ! empty( $stored['data_persistency'] ) ) {
            return;
        }

        PYS()->updateOptions( array( 'data_persistency' => 'keep_data' ) );
    }

    protected function migrate_unify_custom_events(){
        foreach (CustomEventFactory::get() as $event) {
            $event->migrateUnifyGA();
        }
        update_option( 'pys_custom_event_migrate_free', true );
    }
    protected function migrate_11_1_0() {
        global $wpdb;
        $table_name = $wpdb->prefix . 'pys_options';

        $this->create_pys_options_table($table_name);

        $names = [
            'pys_core','pys_facebook','pys_ga','pys_google_ads','pys_gtm','pys_gatags',
            'pys_tiktok','pys_head_footer','pys_pinterest','pys_bing','pys_superpack',
            'pys_CF7','pys_ElementorForm','pys_Fluentform','pys_Formidable','pys_forminator',
            'pys_Gravity','pys_NinjaForm','pys_WPForms','pys_WSForm',
        ];

        $rows = $this->get_options_for_migration($names);

        if (empty($rows)) {
            return; // нечего переносить
        }

        $wpdb->query('START TRANSACTION');
        try {
            $inserted_names = $this->migrate_options($wpdb, $table_name, $rows);

            if (empty($inserted_names)) {
                throw new \RuntimeException('No valid options migrated.');
            }

            $count_new = (int) $wpdb->get_var(
                $wpdb->prepare(
                    "SELECT COUNT(*) FROM $table_name WHERE option_name IN (" .
                    implode(',', array_fill(0, count($inserted_names), '%s')) . ")",
                    $inserted_names
                )
            );

            if ($count_new !== count($inserted_names)) {
                throw new \RuntimeException('Mismatch after migration.');
            }

            $this->cleanup_old_options($wpdb);

            $wpdb->query('COMMIT');
        } catch (\Throwable $e) {
            $wpdb->query('ROLLBACK');
            error_log('Migration 12.1.4 failed: ' . $e->getMessage());
        }
    }

    private function create_pys_options_table($table_name) {
        global $wpdb;
        $charset_collate = $wpdb->get_charset_collate();
        $sql = "CREATE TABLE IF NOT EXISTS $table_name (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        option_name VARCHAR(191) NOT NULL,
        option_value LONGTEXT NOT NULL,
        migrated TINYINT(1) NOT NULL DEFAULT 1,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY  (id),
        UNIQUE KEY option_name (option_name)
    ) $charset_collate;";
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta($sql);
    }

    private function get_options_for_migration(array $names) {
        global $wpdb;
        $placeholders = implode(',', array_fill(0, count($names), '%s'));
        $like = '%' . $wpdb->esc_like('"slug":"pixelyoursite') . '%';

        $sql = "SELECT option_id, option_name, option_value,
                CASE WHEN option_name IN ($placeholders) THEN 'safe' ELSE 'like' END as source_type
            FROM {$wpdb->options}
            WHERE option_value LIKE %s
               OR option_name IN ($placeholders)";

        $params = array_merge($names, [$like], $names);

        return $wpdb->get_results($wpdb->prepare($sql, $params), ARRAY_A);
    }

    private function migrate_options($wpdb, $table_name, array $rows): array {
        $inserted_names = [];
        foreach ($rows as $row) {
            if ($row['source_type'] === 'like' && strpos($row['option_name'], 'pys_api_request_') !== 0) {
                continue;
            }
            $result = $wpdb->replace(
                $table_name,
                [
                    'option_name' => $row['option_name'],
                    'option_value' => $row['option_value'],
                ],
                ['%s','%s']
            );
            if ($result === false) {
                throw new \RuntimeException('Failed to insert ' . $row['option_name']);
            }
            $inserted_names[] = $row['option_name'];
        }
        return $inserted_names;
    }

    private function cleanup_old_options($wpdb) {
        $options = $wpdb->get_results("
        SELECT option_id, option_value FROM {$wpdb->options}
        WHERE (option_value LIKE '%www.pixelyoursite.com%' 
            OR option_value LIKE '%License key is not valid%')
          AND option_name NOT LIKE '%_site_transient%'
    ");

        $delete_ids = [];
        foreach ($options as $opt) {
            $value = maybe_unserialize($opt->option_value);
            $value = isset($value['value']) ? json_decode($value['value']) : '';

            if (isset($value->msg) && strpos((string)$value->msg, 'License key is not valid')) {
                $delete_ids[] = $opt->option_id;
            } elseif ($value && isset($value->last_updated)
                && strtotime($value->last_updated) < strtotime('-1 month')) {
                $delete_ids[] = $opt->option_id;
            } elseif ($value && isset($value->slug) && strpos($value->slug, 'pixelyoursite')) {
                $delete_ids[] = $opt->option_id;
            }
        }

        if ($delete_ids) {
            $wpdb->query(
                "DELETE FROM {$wpdb->options} WHERE option_id IN (" . implode(',', array_map('intval', $delete_ids)) . ")"
            );
        }
    }
    /**
     * Raw stored options of an options group (for example 'pys_facebook'),
     * before defaults are merged over them. Null when nothing is stored.
     *
     * @param string $option_name
     * @return array|null
     */
    private function getStoredGroupOptions( $option_name ) {

        global $wpdb;

        $table = Settings::storage_table();

        if ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table ) ) === $table ) {

            $row = $wpdb->get_row(
                $wpdb->prepare( "SELECT option_value FROM $table WHERE option_name = %s LIMIT 1", $option_name ),
                ARRAY_A
            );

            if ( $row ) {
                $val = maybe_unserialize( $row['option_value'] );
                if ( is_array( $val ) ) {
                    return $val;
                }
            }
        }

        $legacy = get_option( $option_name, null );

        return is_array( $legacy ) ? $legacy : null;
    }

    /**
     * Existing Cookiebot / CookieYes sites keep the old cookie behaviour.
     *
     * The new options "PixelYourSite cookies" default to the category that is
     * always allowed, so session, landing page, traffic source and UTM cookies
     * are written before consent. The owner of an existing integration did not
     * choose that: the old rule waited for statistics or marketing on Cookiebot
     * and for analytics on CookieYes. One field cannot express "or", so
     * statistics (Cookiebot) and analytics (CookieYes) are stored. A new
     * install (nothing stored) keeps the defaults.
     */
    protected function migrate_11_4_9_pys_cookies_category() {

        $stored = $this->getStoredCoreOptions();

        if ( null === $stored ) {
            return; // new install: the defaults apply
        }

        $values = array();

        if ( ! empty( $stored['gdpr_cookiebot_integration_enabled'] ) ) {
            $values['gdpr_cookiebot_pys_cookies_consent_category'] = 'statistics';
        }

        if ( ! empty( $stored['gdpr_cookie_law_info_integration_enabled'] ) ) {
            $values['gdpr_cookie_law_info_pys_cookies_category'] = 'analytics';
        }

        if ( empty( $values ) ) {
            return;
        }

        // Runs on admin_init 5: the core definitions exist (init 9), so this write is live, as in migrate_11_4_7().
        PYS()->updateOptions( $values );
    }

    /**
     * Meta "Medical Content" becomes "Sensitive Data" (option keys unchanged),
     * same rules as PixelYourSite Pro:
     * - content_ids, content_type and contents can no longer be removed: they
     *   leave every stored selection;
     * - option on: only the default keys that are new in this version are
     *   added; a key of the old list the owner left unselected stays unselected;
     * - option off and the selection is still a shipped default: it becomes the
     *   new default; an edited selection is kept.
     * "Don't track search pages" stays off everywhere (new key, default false).
     * Runs once, by version: the key equals the release that ships it.
     * Also seeds the cookie categories of existing Cookiebot / CookieYes sites.
     */
    protected function migrate_11_4_9() {

        // First, so the early return below cannot skip it.
        $this->migrate_11_4_9_pys_cookies_category();

        $stored = $this->getStoredGroupOptions( 'pys_facebook' );

        if ( null === $stored || ! array_key_exists( 'do_not_track_medical_param', $stored ) ) {
            return; // nothing stored: the new defaults apply
        }

        $selection = SensitiveData::cleanSelection( $stored['do_not_track_medical_param'] );

        if ( ! empty( $stored['enabled_medical'] ) ) {
            $selection = array_values( array_unique( array_merge( $selection, SensitiveData::newDefaultKeys() ) ) );
        } elseif ( SensitiveData::isLegacyDefault( $stored['do_not_track_medical_param'] ) ) {
            $selection = SensitiveData::DEFAULT_SELECTION;
        }

        // The multi-select always stores an empty first entry (its hidden field).
        Facebook()->updateOptions( array( 'do_not_track_medical_param' => array_merge( array( '' ), $selection ) ) );
    }

    protected function migrate_10_1_1_1()
    {
        if (!in_array('category_name', Facebook()->getOption('do_not_track_medical_param'))) {
            Facebook()->updateOptions([
                'do_not_track_medical_param' => array_merge(Facebook()->getOption('do_not_track_medical_param'), ['category_name']),
            ]);
        }
    }
    protected function migrate_10_0_0()
    {
        if(GTM()->getOption('gtm_dataLayer_name') === 'dataLayerPYS'){
            GTM()->updateOptions([
                "gtm_dataLayer_name" => 'dataLayer',
            ]);
        }
    }
    protected function migrate_9_6_1() {
        $globalOptions = [
            "block_robot_enabled" => true,
        ];
        PYS()->updateOptions($globalOptions);
    }
    protected function migrate_9_5_6() {
        $ga_tags_woo_options = [];
        $ga_tags_edd_options = [];
        if(GA()->enabled()){
            $ga_tags_woo_options = [
                'woo_variable_as_simple' => GATags()->getOption('woo_variable_as_simple') ?? GA()->getOption('woo_variable_as_simple'),
                'woo_variations_use_parent_name' => GATags()->getOption('woo_variations_use_parent_name') ?? GA()->getOption('woo_variations_use_parent_name'),
                'woo_content_id' => GATags()->getOption('woo_content_id') ?? GA()->getOption('woo_content_id'),
                'woo_content_id_prefix' => GATags()->getOption('woo_content_id_prefix') ?? GA()->getOption('woo_content_id_prefix'),
                'woo_content_id_suffix' => GATags()->getOption('woo_content_id_suffix') ?? GA()->getOption('woo_content_id_suffix'),
            ];

            $ga_tags_edd_options = [
                'edd_content_id' => GATags()->getOption('edd_content_id') ?? GA()->getOption('edd_content_id'),
                'edd_content_id_prefix' => GATags()->getOption('edd_content_id_prefix') ?? GA()->getOption('edd_content_id_prefix'),
                'edd_content_id_suffix' => GATags()->getOption('edd_content_id_suffix') ?? GA()->getOption('edd_content_id_suffix'),
            ];
        }
        else{
            return false;
        }
        GATags()->updateOptions($ga_tags_woo_options);
        GATags()->updateOptions($ga_tags_edd_options);
    }
    protected function migrate_9_0_0() {
        $globalOptions = [
            "automatic_events_enabled" => PYS()->getOption("signal_events_enabled") || PYS()->getOption("automatic_events_enabled"),
            "automatic_event_form_enabled" => PYS()->getOption("signal_form_enabled"),
            "automatic_event_download_enabled" => PYS()->getOption("signal_download_enabled"),
            "automatic_event_comment_enabled" => PYS()->getOption("signal_comment_enabled"),
            "automatic_event_scroll_enabled" => PYS()->getOption("signal_page_scroll_enabled"),
            "automatic_event_time_on_page_enabled" => PYS()->getOption("signal_time_on_page_enabled"),
            "automatic_event_scroll_value" => PYS()->getOption("signal_page_scroll_value"),
            "automatic_event_time_on_page_value" => PYS()->getOption("signal_time_on_page_value"),
            "automatic_event_download_extensions" => PYS()->getOption("download_event_extensions"),
        ];
        PYS()->updateOptions($globalOptions);
    }

    protected function migrate_7_1_0_bing_defaults() {

        $bing_defaults = array(
            'gdpr_bing_prior_consent_enabled' => true,
            'gdpr_cookiebot_bing_consent_category' => 'marketing',
        );

        // update settings
        PYS()->updateOptions( $bing_defaults );
        PYS()->reloadOptions();

    }
}

function FunctionMigrate() {
    return FunctionsMigrate::instance();
}

FunctionMigrate();