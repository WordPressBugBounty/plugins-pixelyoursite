<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * Cached form lists of the form plugins, for the event editor and MCP.
 */
class FormListCache {

    const GROUP = 'pys';

    /**
     * Short lifetime: a persistent object cache would otherwise keep a stale list.
     */
    const TTL = 300;

    /**
     * Published posts of a form post type.
     *
     * @param string $postType
     * @return array<int, string> post ID => title
     */
    public static function posts( $postType ) {
        return self::remember( self::postsKey( $postType ), function () use ( $postType ) {
            global $wpdb;
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
            $rows = $wpdb->get_results(
                $wpdb->prepare(
                    "SELECT ID, post_title FROM {$wpdb->posts} WHERE post_type = %s AND post_status = 'publish'",
                    $postType
                )
            );

            return wp_list_pluck( (array) $rows, 'post_title', 'ID' );
        } );
    }

    /**
     * Cached list, loaded on a miss. An empty list is cached too.
     *
     * @param string   $key
     * @param callable $load Returns the list.
     * @return array
     */
    public static function remember( $key, callable $load ) {
        $forms = wp_cache_get( $key, self::GROUP );
        if ( ! is_array( $forms ) ) {
            $forms = (array) $load();
            wp_cache_set( $key, $forms, self::GROUP, self::TTL );
        }

        return $forms;
    }

    /**
     * Drops the cached list when a form of the post type is saved or deleted,
     * so a new form shows up in the editor at once.
     *
     * @param string $postType
     */
    public static function flushOnChange( $postType ) {
        $key = self::postsKey( $postType );

        add_action( 'save_post_' . $postType, function () use ( $key ) {
            wp_cache_delete( $key, self::GROUP );
        } );
        add_action( 'deleted_post', function ( $postId, $post = null ) use ( $key, $postType ) {
            if ( $post instanceof \WP_Post && $post->post_type === $postType ) {
                wp_cache_delete( $key, self::GROUP );
            }
        }, 10, 2 );
    }

    private static function postsKey( $postType ) {
        return 'forms-' . $postType;
    }
}
