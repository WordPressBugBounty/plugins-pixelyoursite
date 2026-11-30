<?php
namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

/**
 * Limits how long one PHP request spends on server-side event sends.
 *
 * - A platform that did not answer (timeout, no connection) gets no more
 *   sends: for the rest of this request and, for every request, for a short
 *   pause afterwards.
 * - All sends of one request share a time budget; a send's timeout is cut to
 *   what is left of it, and nothing starts once it is spent.
 *
 * Events that are not sent are counted and reported in one log line per
 * platform when the request ends.
 */
class ServerSendGuard {

    /** Seconds all sends of one request may take together. */
    const BUDGET = 15;

    /** Seconds a platform that did not answer is left alone. */
    const PAUSE = 60;

    const TRANSIENT_PREFIX = 'pys_server_paused_';

    const LABELS = array(
        'facebook' => 'Meta Conversions API',
        'openai'   => 'OpenAI Conversions API',
    );

    /** @var float|null */
    private static $deadline = null;

    /** @var array platform => reason, platforms that get no more sends here */
    private static $paused = array();

    /** @var array platform => array( reason => string, count => int, failed_here => bool ) */
    private static $skipped = array();

    /** @var bool */
    private static $report_registered = false;

    /**
     * Whether a send to $platform may start now. When it may not, the event
     * is counted as not sent.
     *
     * @param string $platform
     * @return bool
     */
    public static function allow( $platform ) {
        self::startBudget();

        if ( ! isset( self::$paused[ $platform ] ) ) {
            $reason = get_transient( self::TRANSIENT_PREFIX . $platform );
            self::$paused[ $platform ] = is_string( $reason ) && '' !== $reason ? $reason : false;
        }

        if ( false !== self::$paused[ $platform ] ) {
            self::skip( $platform, self::$paused[ $platform ] );
            return false;
        }

        if ( self::remaining() < 1 ) {
            self::skip( $platform, sprintf( 'the %d s send time of this request was used up', self::budget() ) );
            return false;
        }

        return true;
    }

    /**
     * A send timeout cut to what is left of the budget.
     *
     * @param int $timeout Seconds
     * @return int
     */
    public static function timeout( $timeout ) {
        self::startBudget();

        $timeout = max( 1, (int) $timeout );
        if ( self::budget() <= 0 ) {
            return $timeout;
        }

        return max( 1, min( $timeout, (int) floor( self::remaining() ) ) );
    }

    /**
     * A send to $platform got no answer. Later sends of this request are
     * dropped; other requests skip it for PAUSE seconds unless the budget,
     * not the platform, ran out.
     *
     * @param string $platform
     * @param string $error
     * @return void
     */
    public static function failed( $platform, $error ) {
        $error = trim( (string) $error );

        if ( self::budget() > 0 && self::remaining() < 1 ) {
            self::$paused[ $platform ] = sprintf( 'the %d s send time of this request was used up', self::budget() );
            return;
        }

        $error = '' !== $error ? $error : 'connection error';
        self::$paused[ $platform ] = sprintf( 'it did not answer (%s)', $error );
        self::noteSkip( $platform, $error, 0, true );

        $pause = self::pause();
        if ( $pause > 0 ) {
            set_transient( self::TRANSIENT_PREFIX . $platform, sprintf( 'sends are paused after it did not answer (%s)', $error ), $pause );
        }
    }

    /**
     * Forget the state of this request (tests, long CLI runs).
     *
     * @return void
     */
    public static function reset() {
        self::$deadline = null;
        self::$paused   = array();
        self::$skipped  = array();
    }

    /**
     * The log lines for the events not sent so far.
     *
     * @return string[]
     */
    public static function reportLines() {
        $lines = array();
        foreach ( self::$skipped as $platform => $info ) {
            if ( $info['count'] < 1 && ! $info['failed_here'] ) {
                continue;
            }
            $label = isset( self::LABELS[ $platform ] ) ? self::LABELS[ $platform ] : $platform;
            if ( $info['failed_here'] ) {
                $line = sprintf( '%s did not answer (%s); %d more server event(s) of this request not sent.', $label, $info['reason'], $info['count'] );
                if ( self::pause() > 0 ) {
                    $line .= sprintf( ' Sends to it are paused for %d s.', self::pause() );
                }
            } else {
                $line = sprintf( '%s: %d server event(s) not sent: %s.', $label, $info['count'], $info['reason'] );
            }
            $lines[] = $line;
        }

        return $lines;
    }

    /**
     * Write the report once, when the request ends.
     *
     * @return void
     */
    public static function report() {
        foreach ( self::reportLines() as $line ) {
            PYS()->getLog()->error( $line );
        }
        self::$skipped = array();
    }

    /**
     * Seconds left of the budget.
     *
     * @return float
     */
    private static function remaining() {
        if ( null === self::$deadline ) {
            return PHP_INT_MAX;
        }

        return self::$deadline - microtime( true );
    }

    private static function startBudget() {
        if ( null === self::$deadline && self::budget() > 0 ) {
            self::$deadline = microtime( true ) + self::budget();
        }
    }

    /**
     * @return int Seconds; 0 turns the budget off
     */
    private static function budget() {
        return max( 0, (int) apply_filters( 'pys_server_send_budget', self::BUDGET ) );
    }

    /**
     * @return int Seconds; 0 turns the pause off
     */
    private static function pause() {
        return max( 0, (int) apply_filters( 'pys_server_send_pause', self::PAUSE ) );
    }

    private static function skip( $platform, $reason ) {
        self::noteSkip( $platform, $reason, 1, false );
    }

    private static function noteSkip( $platform, $reason, $count, $failed_here ) {
        if ( ! isset( self::$skipped[ $platform ] ) ) {
            self::$skipped[ $platform ] = array( 'reason' => $reason, 'count' => 0, 'failed_here' => false );
        }
        self::$skipped[ $platform ]['count'] += $count;
        if ( $failed_here ) {
            self::$skipped[ $platform ]['reason']      = $reason;
            self::$skipped[ $platform ]['failed_here'] = true;
        }

        if ( ! self::$report_registered ) {
            self::$report_registered = true;
            // Runs after the shutdown hooks, where deferred sends happen.
            register_shutdown_function( array( __CLASS__, 'report' ) );
        }
    }
}
