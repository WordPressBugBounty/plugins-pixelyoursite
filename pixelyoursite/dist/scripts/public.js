/* global pysOptions */


! function ($, options) {
    if (options.debug) {
        console.log('PYS:', options);
    }
    var uniqueId = {};

    let gtm_variables = {};
    let gtm_datalayername = "dynamicVariable";

    // Resolved by cookieDomain() on first use, not here.
    var probedCookieDomain = null;

    /**
     * Domain attribute for cookies we write. Probed once, on first use (not
     * at load) so the probe's own write lands behind whatever consent gate
     * the caller is behind.
     *
     * Not suppressed by options.cookie.disabled_all_cookie: deleting a
     * cookie needs the same domain it was written on, so suppressing here
     * would leave parent-scoped cookies in place while appearing removed.
     *
     * Memoised only after the probe runs, so a disabled_all_cookie or option
     * arriving later over REST is still honored.
     *
     * An answer already reported to PHP in pys_cd is reused, so the probe
     * runs once per visitor, not once per page load.
     */
    function cookieDomain() {
        if (probedCookieDomain !== null) {
            return probedCookieDomain;
        }
        if (!options || !options.hasOwnProperty("track_cookie_for_subdomains")
            || !options.track_cookie_for_subdomains) {
            return '';
        }
        probedCookieDomain = reportedCookieDomain();
        if (probedCookieDomain === null) {
            probedCookieDomain = probeCookieDomain();
        }
        return probedCookieDomain;
    }

    /**
     * The domain an earlier page load verified and stored in pys_cd, or
     * null when there is nothing usable and the probe has to run.
     *
     * The browser sending us pys_cd scoped to that domain is itself proof
     * the scope is accepted, so no probe is needed. The value is checked
     * against the current host on a label boundary; anything else (another
     * site's value, a tampered one) is ignored and the probe decides.
     *
     * A value with the shape of a public suffix (co.uk, github.io) is
     * test-written before it is trusted: the value is not the cookie's own
     * scope, so a sibling subdomain can plant one, and reusing it would
     * make every PYS cookie this visitor gets vanish. PHP validates the
     * same value only for its own writes; this covers ours. The test costs
     * one throwaway write, and only for values of that shape — see
     * suspiciousCookieDomain().
     *
     * 'host-only' is deliberately not reused: it may be a false negative
     * from a full cookie jar, and reportCookieDomain() replaces it once a
     * probe succeeds, so re-probing lets it self-heal. The other false
     * negative — a domain narrower than the registrable one, from the same
     * full jar — is accepted as is: it is reused and stays until pys_cd
     * expires (365 days) or is cleared, because re-probing it would put the
     * throwaway write back on every page load for every visitor.
     */
    function reportedCookieDomain() {
        var reported, host;
        try {
            reported = Cookies.get('pys_cd');
            host = String(location.hostname || '').toLowerCase();
        } catch (e) {
            return null;
        }
        if (!reported || reported === 'host-only') return null;
        reported = String(reported).toLowerCase();
        if (reported.indexOf('.') === -1 || !host) return null;
        if (host !== reported && host.slice(-(reported.length + 1)) !== '.' + reported) {
            return null;
        }
        if (suspiciousCookieDomain(reported) && !cookieDomainAccepted('.' + reported)) {
            return null;
        }
        return '.' + reported;
    }

    /**
     * Whether a reported domain has the shape of a public suffix and so
     * needs a test write before it is reused: two labels that are both
     * short (co.uk, com.au, net.br, ac.jp), or one of the multi-tenant
     * hosts whose registrable part is a subdomain (github.io, vercel.app).
     * A real two-label domain of that shape (hp.com) pays one throwaway
     * write per page load — what every site paid before pys_cd was reused.
     */
    function suspiciousCookieDomain(domain) {
        var labels = String(domain).split('.');
        if (labels.length === 2 && labels[0].length <= 3 && labels[1].length <= 3) {
            return true;
        }
        var known = ['github.io', 'vercel.app', 'pages.dev', 'wpcomstaging.com',
            'appspot.com', 'netlify.app', 'herokuapp.com', 'myshopify.com'];
        return known.indexOf(domain) !== -1;
    }

    /**
     * Find the broadest domain this browser will actually accept a cookie
     * on, walking from the broadest candidate inward.
     *
     * We used to rely on tldjs.getDomain(), but its bundled Public Suffix
     * List predates ~2018 and returns the public suffix itself for newer
     * domains (vercel.app, pages.dev, wpcomstaging.com), so cookies scoped
     * there were silently dropped. Asking the browser instead keeps us in
     * sync with its own current PSL.
     *
     * The probe cookie is written and removed synchronously, carries no
     * data, and never outlives this call. If a consent tool blocks the
     * write, cookieDomainAccepted() reports it rejected and we fall through
     * to host-only — the correct outcome.
     *
     * Returns '' when nothing works (IP/single-label host, or all writes
     * blocked); host-only is never rejected, so it's the safe floor.
     */
    function probeCookieDomain() {
        var host = '';
        try { host = String(location.hostname || ''); } catch (e) { return ''; }

        // No Domain attribute is valid for an IP literal or a dotless host.
        if (!host || host.indexOf('.') === -1) return '';
        if (host.indexOf(':') !== -1) return '';          // IPv6 literal
        if (/^[\d.]+$/.test(host)) return '';             // IPv4 literal

        var labels = host.split('.');
        // Broadest first: last two labels, then three, ... up to the full host.
        for (var take = 2; take <= labels.length; take++) {
            var candidate = '.' + labels.slice(labels.length - take).join('.');
            if (cookieDomainAccepted(candidate)) return candidate;
        }
        return '';
    }

    /**
     * Write a throwaway cookie at $candidate and report whether it stuck.
     * A false negative is possible if the jar is at its per-domain limit;
     * we then fall through to a narrower candidate and ultimately host-only.
     *
     * The name is fixed: consent scanners (Cookiebot and the like) record
     * every write, not the jar afterwards, and a random name made each
     * crawled page a new entry in the site's cookie declaration. The random
     * part lives in the value instead, which still tells this write apart
     * from a stale cookie left behind by an earlier, interrupted probe.
     */
    function cookieDomainAccepted(candidate) {
        var name = 'pys_dt';
        var value = String(Math.floor(Math.random() * 1e9));
        var accepted = false;
        try {
            document.cookie = name + '=' + value + '; path=/; domain=' + candidate + '; SameSite=Lax';
            accepted = ('; ' + document.cookie + ';').indexOf('; ' + name + '=' + value + ';') !== -1;
        } catch (e) {
            return false;
        } finally {
            // Remove either way; deleting an unset cookie is a no-op.
            try {
                document.cookie = name + '=; path=/; domain=' + candidate + '; max-age=0';
            } catch (e) {}
        }
        return accepted;
    }

    /**
     * Hand PHP the cookie domain that probeCookieDomain() verified, since
     * PHP has no Public Suffix List and guesses wrong on hosts like
     * shop.example.co.uk or mysite.github.io — scoping its cookies to a
     * public suffix the browser then drops.
     *
     * Value is the site's registrable domain (no PII, same for every
     * visitor); PHP validates it against the request host before use (see
     * pys_cookie_domain_resolve).
     *
     * Written from manageCookies() under the same consent gates as every
     * other cookie, not unconditionally.
     *
     * No domain at all is an answer too — see reportHostOnlyCookieDomain().
     */
    function reportCookieDomain(resolved) {
        var bare = resolved ? String(resolved).replace(/^\./, '') : '';
        if (!bare || bare.indexOf('.') === -1) {
            reportHostOnlyCookieDomain();
            return;
        }
        try {
            if (Cookies.get('pys_cd') === bare) return; // already reported
            // A 'host-only' answer from an earlier load is a separate jar
            // entry (no Domain attribute), and PHP reads whichever the
            // browser sends first — so it is removed, not outranked.
            Cookies.remove('pys_cd', { path: '/', domain: '' });
            Cookies.set('pys_cd', bare, {
                expires: 365,
                path: '/',
                domain: resolved,
                sameSite: 'Lax'
            });
        } catch (e) {}
    }

    /**
     * Tell PHP that host-only is the scope in use: the option asks for a
     * Domain attribute, but probeCookieDomain() found none this browser
     * accepts (a public-suffix host such as example.github.io, or every
     * candidate write refused). Without this PHP cannot tell "not answered
     * yet" from "never will", and withholds its own cookies for ever.
     *
     * Only with the option on: off, PHP writes host-only already and waits
     * for nothing. Never overwrites an existing report — a domain accepted
     * on an earlier load outranks a probe that failed on this one (a full
     * cookie jar gives a false negative).
     */
    function reportHostOnlyCookieDomain() {
        if (!options || !options.track_cookie_for_subdomains) return;
        try {
            if (Cookies.get('pys_cd') !== undefined) return; // an answer exists
            Cookies.set('pys_cd', 'host-only', {
                expires: 365,
                path: '/',
                sameSite: 'Lax'
            });
        } catch (e) {}
    }

    // Per-page referrer for Facebook CAPI events. Captured once per script
    // load so SPA-style navigations within the same HTML document do not
    // overwrite it. Internal/external is NOT filtered — Meta expects this
    // field to describe the URL of the previous page for THIS event.
    var pageReferrer = '';
    try {
        pageReferrer = stripUrlQuery((document.referrer || '').toString());
    } catch (e) {}

    // Session-entry referrer (fallback). Captured at session start the first
    // time the visitor lands from an EXTERNAL site, mirrored to a session
    // cookie so PHP can read it for orphan events (async/cron) that arrive
    // without a per-page payload. Never the primary source.
    var PYS_SESSION_ENTRY_REFERRER_KEY = 'pys_session_entry_referrer';
    function stripUrlQuery(url) {
        if (!url) return '';
        var clean = String(url);
        var q = clean.indexOf('?');
        if (q !== -1) clean = clean.substring(0, q);
        var h = clean.indexOf('#');
        if (h !== -1) clean = clean.substring(0, h);
        return clean;
    }
    var sessionEntryReferrer = '';
    function getOrInitSessionEntryReferrer(consentGranted) {
        var value = '';
        try {
            if (typeof window.sessionStorage !== 'undefined') {
                value = window.sessionStorage.getItem(PYS_SESSION_ENTRY_REFERRER_KEY) || '';
            }
        } catch (e) {}

        // Runs at script load; a consent tool's automatic blocking can hold
        // js.cookie back until consent, and the whole file must survive that.
        if (!value && typeof Cookies !== 'undefined') {
            var cookieValue = Cookies.get(PYS_SESSION_ENTRY_REFERRER_KEY);
            if (cookieValue && cookieValue !== 'undefined') {
                value = cookieValue;
                try {
                    if (typeof window.sessionStorage !== 'undefined') {
                        window.sessionStorage.setItem(PYS_SESSION_ENTRY_REFERRER_KEY, value);
                    }
                } catch (e) {}
            }
        }

        if (!value) {
            var raw = '';
            try {
                raw = stripUrlQuery((document.referrer || '').toString());
            } catch (e) {}
            if (raw) {
                var refHost = '';
                try {
                    refHost = new URL(raw).hostname;
                } catch (e) {}
                if (refHost && refHost !== window.location.hostname) {
                    value = raw;
                    try {
                        if (typeof window.sessionStorage !== 'undefined') {
                            window.sessionStorage.setItem(PYS_SESSION_ENTRY_REFERRER_KEY, value);
                        }
                    } catch (e) {}
                }
            }
        }

        // Mirror to a session cookie only once consent is given. The cookie
        // is session-scoped (no expires) and dies with the browser, just
        // like the sessionStorage entry.
        if (value && consentGranted && options && options.cookie
            && !options.cookie.disabled_all_cookie) {
            var existingCookie = Cookies.get(PYS_SESSION_ENTRY_REFERRER_KEY);
            if (!existingCookie || existingCookie === 'undefined') {
                Cookies.set(PYS_SESSION_ENTRY_REFERRER_KEY, value, { path: '/', domain: cookieDomain() });
            }
        }

        sessionEntryReferrer = value;
        return value;
    }

    // Populate sessionStorage / sessionEntryReferrer immediately. Cookie
    // mirroring is deferred to the consent-gated path in Facebook.loadPixel().
    getOrInitSessionEntryReferrer(false);

    // Per-page event referrer (session cookie). Snapshot of document.referrer
    // for the CURRENT page, refreshed on every page load. Read server-side
    // by saveFbTagsInOrder() to capture the buyer's checkout-page referrer
    // for orphan CAPI events (APT, gateway webhooks, manual status changes).
    // Internal URLs are intentionally NOT filtered — the goal is the page
    // that led the buyer to checkout, which is usually internal.
    // If document.referrer is empty (direct navigation), the previous value
    // is preserved so a session that began with an external referrer keeps
    // it across same-tab navigations.
    var PYS_EVENT_REFERRER_KEY = 'pys_event_referrer';
    function writeEventReferrerCookie() {
        if (!pageReferrer) {
            return;
        }
        if (!options || !options.cookie || options.cookie.disabled_all_cookie) {
            return;
        }
        try {
            Cookies.set(PYS_EVENT_REFERRER_KEY, pageReferrer, { path: '/', domain: cookieDomain() });
        } catch (e) {}
    }
    /**
     * Resolve parameter value based on mode (static or dynamic)
     *
     * @param {Object|string} param - Parameter object with { value, selector } or string value
     * @param {string} key - Parameter key name
     * @returns {string|null} - Resolved value
     */
    function resolveParamValue(param, key = '') {
        // 1️⃣ null / undefined - skip this parameter
        if (param === null || param === undefined) {
            return null;
        }

        // 2️⃣ Handle primitive types (string, number, boolean)
        if (typeof param !== 'object') {
            return param;
        }

        // 3️⃣ Handle arrays - process each element recursively
        if (Array.isArray(param)) {
            return param.map(item => resolveParamValue(item, key));
        }

        // 4️⃣ Check if this is a configuration object (has value/selector/dynamic/input_type)
        const isConfigObject =
            ('value' in param || 'selector' in param || 'dynamic' in param || 'input_type' in param) &&
            Object.keys(param).every(k =>
                ['value', 'selector', 'dynamic', 'input_type', 'name'].includes(k)
            );

        if (isConfigObject) {
            // STATIC MODE: selector is empty or dynamic is false
            const isStatic =
                (!param.dynamic || param.dynamic === false) ||
                (!param.selector || param.selector.trim() === '');

            if (isStatic) {
                let value = param.value ?? null;

                // Apply numeric conversion if needed
                if (param.input_type === "float" || param.input_type === "int") {
                    value = extractNumericValue(value, param.input_type === "int");
                }

                return value;
            }

            // DYNAMIC MODE: selector is present
            try {
                const el = document.querySelector(param.selector);
                if (!el) {
                    return null;
                }

                let value =
                    el.value ||
                    el.innerText ||
                    el.textContent ||
                    el.getAttribute("content") ||
                    el.getAttribute("data-value") ||
                    null;

                // Apply numeric conversion if needed
                if (param.input_type === "float" || param.input_type === "int") {
                    value = extractNumericValue(value, param.input_type === "int");
                }

                return value;
            } catch (e) {
                return null;
            }
        }

        // 5️⃣ Plain object (like ecommerce data) - recursively process nested values
        return Object.fromEntries(
            Object.entries(param)
                .map(([k, v]) => [k, resolveParamValue(v, k)])
                .filter(([k, v]) => v !== null && v !== undefined)
        );
    }

    function extractNumericValue(value, isInt = false) {
        if (value === null || value === undefined) {
            return null;
        }
        if (isInt) {
            return parseInt(value);
        }
        return parseFloat(value);
    }
    var dummyPinterest = function () {

        /**
         * Public API
         */
        return {
            // Must mirror the real module's surface. Utils.fireEventForAllPixel()
            // calls tag() on every pixel unconditionally, so a stand-in without it
            // throws "Pinterest.tag is not a function" whenever the add-on is not
            // installed and this dummy stays in place.
            tag: function () {
                return "pinterest";
            },
            isEnabled: function () {},
            disable: function () {},
            loadPixel: function () {},
            fireEvent: function (name, data) {
                return false;
            },
            onAdSenseEvent: function (event) {},
            onClickEvent: function (params) {},
            onWatchVideo: function (params) {},
            onCommentEvent: function () {},
            onDownloadEvent: function (params) {},
            onFormEvent: function (params) {},
            onWooAddToCartOnButtonEvent: function (product_id) {},
            onWooAddToCartOnSingleEvent: function (product_id, qty, is_variable, is_external, $form) {},
            onWooRemoveFromCartEvent: function (cart_item_hash) {},
            onWooAffiliateEvent: function (product_id) {},
            onWooPayPalEvent: function (event) {},
            onEddAddToCartOnButtonEvent: function (download_id, price_index, qty) {},
            onEddRemoveFromCartEvent: function (item) {},
            onPageScroll: function (event) {},
            onTime: function (event) {},

        }

    }();

    var dummyBing = function () {

        /**
         * Public API
         */
        return {
            // See dummyPinterest: tag() is required by Utils.fireEventForAllPixel().
            tag: function () {
                return "bing";
            },
            isEnabled: function () {},
            disable: function () {},
            loadPixel: function () {},
            fireEvent: function (name, data) {
                return false;
            },
            onAdSenseEvent: function () {},
            onClickEvent: function (params) {},
            onWatchVideo: function (params) {},
            onCommentEvent: function () {},
            onFormEvent: function (params) {},
            onDownloadEvent: function (params) {},
            onWooAddToCartOnButtonEvent: function (product_id) {},
            onWooAddToCartOnSingleEvent: function (product_id, qty, is_variable, is_external, $form) {},
            onWooRemoveFromCartEvent: function (cart_item_hash) {},
            onWooAffiliateEvent: function (product_id) {},
            onWooPayPalEvent: function () {},
            onEddAddToCartOnButtonEvent: function (download_id, price_index, qty) {},
            onEddRemoveFromCartEvent: function (item) {},
            onPageScroll: function (event) {},
            onTime: function (event) {},
        }

    }();

	var dummyReddit = function () {
		/**
		 * Public API
		 */
		return {
			tag: function () {
				return "reddit";
			},
			isEnabled: function () {},
			disable: function () {},
			loadPixel: function () {},
			fireEvent: function ( name, data ) {
				return false;
			},
			onAdSenseEvent: function ( event ) {},
			onClickEvent: function ( params ) {},
			onWatchVideo: function ( params ) {},
			onCommentEvent: function ( event ) {},
			onFormEvent: function ( params ) {},
			onDownloadEvent: function ( params ) {},
			onWooAddToCartOnButtonEvent: function ( product_id ) {},
			onWooAddToCartOnSingleEvent: function ( product_id, qty, product_type, is_external, $form ) {},
			onWooRemoveFromCartEvent: function ( cart_item_hash ) {},
			onWooAffiliateEvent: function ( product_id ) {},
			onWooPayPalEvent: function ( event ) {},
			onEddAddToCartOnButtonEvent: function ( download_id, price_index, qty ) {},
			onEddRemoveFromCartEvent: function ( item ) {},
			onPageScroll: function ( event ) {},
			onTime: function ( event ) {},
		}
	}();


    /**
     * WP Consent API as the consent source (047). Same reading rule as PHP
     * (includes/class-wp-consent-api.php): the visitor's per-service answer,
     * then the category cookie (allow / deny, whatever the type), then the
     * consent type (opt-out: yes; opt-in: no; "functional": yes, banners treat
     * it as always allowed; no type: yes). While a banner still has to define
     * the type in the browser, tags wait for it, at most 3 seconds, and only when
     * the visitor's own cookies do not already answer.
     */
    var wcaState = { typeSeen: false, timedOut: false, timer: null };

    function wcaActive() {
        return !!( options.gdpr && options.gdpr.consent_source === 'wp_consent_api' );
    }

    function wcaOptions() {
        return ( options.gdpr && options.gdpr.wp_consent_api ) || {};
    }

    function wcaSlug( pixel ) {
        if ( pixel === 'analytics' ) {
            return 'ga';
        }
        return pixel === 'click_ids' ? 'identity' : pixel;
    }

    function wcaCategory( pixel ) {
        var categories = wcaOptions().categories || {};
        return categories[ wcaSlug( pixel ) ] || 'marketing';
    }

    function wcaPrefix() {
        if ( window.consent_api && window.consent_api.cookie_prefix ) {
            return window.consent_api.cookie_prefix;
        }
        return wcaOptions().cookie_prefix || 'wp_consent';
    }

    function wcaReadCookie( name ) {
        var parts = document.cookie ? document.cookie.split( ';' ) : [];
        for ( var i = 0; i < parts.length; i++ ) {
            var part = parts[ i ].replace( /^\s+/, '' );
            if ( part.indexOf( name + '=' ) === 0 ) {
                var value = part.substring( name.length + 1 );
                try {
                    return decodeURIComponent( value );
                } catch ( e ) {
                    return value;
                }
            }
        }
        return null;
    }

    function wcaType() {
        if ( typeof window.wp_consent_type !== 'undefined' && window.wp_consent_type ) {
            return String( window.wp_consent_type );
        }
        if ( window.consent_api && window.consent_api.consent_type ) {
            return String( window.consent_api.consent_type );
        }
        return wcaOptions().type || '';
    }

    function wcaWaiting() {
        return !!wcaOptions().wait_for_type
            && !wcaState.typeSeen
            && !wcaState.timedOut
            && !( typeof window.wp_consent_type !== 'undefined' && window.wp_consent_type );
    }

    function wcaServiceAnswer( pixel ) {
        var service = ( wcaOptions().services || {} )[ wcaSlug( pixel ) ];
        if ( !service ) {
            return null;
        }
        var raw = wcaReadCookie( wcaPrefix() + '_consented_services' );
        if ( !raw ) {
            return null;
        }
        try {
            var map = JSON.parse( raw );
            return map && Object.prototype.hasOwnProperty.call( map, service ) ? !!map[ service ] : null;
        } catch ( e ) {
            return null;
        }
    }

    /**
     * The visitor's own cookies: true / false when they answer (per-service
     * answer, then the category cookie, "functional" is always allowed), null
     * when they do not and the consent type decides.
     */
    function wcaCookieAnswer( pixel ) {
        var service = wcaServiceAnswer( pixel );
        if ( service !== null ) {
            return service;
        }
        var category = wcaCategory( pixel );
        var cookie = wcaReadCookie( wcaPrefix() + '_' + category );
        if ( cookie === 'allow' ) {
            return true;
        }
        if ( cookie === 'deny' ) {
            return false;
        }
        if ( category === 'functional' ) {
            return true;
        }
        return null;
    }

    function wcaAllowed( pixel ) {
        var answer = wcaCookieAnswer( pixel );
        if ( answer !== null ) {
            return answer;
        }
        var type = wcaType();
        if ( !type ) {
            return true; // no consent type: no consent management
        }
        return type.indexOf( 'optout' ) !== -1;
    }

    function wcaLimited( pixel ) {
        if ( !wcaOptions().limited_mode ) {
            return false;
        }
        if ( pixel === 'bing' ) {
            // only with a Bing add-on that sends the visitor's ad_storage (4.2.7.1+)
            return !!wcaOptions().bing_limited;
        }
        return pixel === 'analytics' || pixel === 'ga' || pixel === 'google_ads';
    }

    /**
     * Utils.consentGiven() for this source. `explicit` and `ignoreRestrictedMode`
     * keep their meaning: a real answer only, no limited mode.
     */
    function wcaGiven( pixel, ignoreRestrictedMode, explicit ) {
        // Nothing known yet: wait for the consent type. A cookie answer does not wait.
        if ( wcaCookieAnswer( pixel ) === null && wcaWaiting() ) {
            return false;
        }
        if ( wcaAllowed( pixel ) ) {
            return true;
        }
        return !ignoreRestrictedMode && !explicit && wcaLimited( pixel );
    }

    /** Allowed right now: the cookie answer when there is one, else the type rule once the type is known. */
    function wcaAllowedNow( pixel ) {
        var answer = wcaCookieAnswer( pixel );
        if ( answer !== null ) {
            return answer;
        }
        return !wcaWaiting() && wcaAllowed( pixel );
    }

    /** Google Consent Mode flags from the visitor's own cookies. */
    function wcaGoogleFlags() {
        var analytics = wcaAllowedNow( 'ga' ) ? 'granted' : 'denied';
        var ads = wcaAllowedNow( 'google_ads' ) ? 'granted' : 'denied';
        return {
            'analytics_storage': analytics,
            'ad_storage': ads,
            'ad_user_data': ads,
            'ad_personalization': ads,
        };
    }

    /** The consent type the browser learnt, for the server (session cookie). */
    function wcaRememberType() {
        var type = ( typeof window.wp_consent_type !== 'undefined' && window.wp_consent_type ) ? String( window.wp_consent_type ) : '';
        if ( !type && wcaState.timedOut && wcaOptions().wait_for_type ) {
            type = 'none'; // the banner set no type within 3 s: the server falls back to its own type
        }
        var name = wcaOptions().type_cookie || 'pys_wca_type';
        // "disable all cookies" also covers this one; options.cookie may not exist this early (then write)
        var cookiesOff = !!( options.cookie && options.cookie.disabled_all_cookie );
        if ( type && !cookiesOff && wcaReadCookie( name ) !== type ) {
            document.cookie = name + '=' + encodeURIComponent( type ) + '; path=/; samesite=lax'
                + ( window.location.protocol === 'https:' ? '; secure' : '' );
        }
    }

    /**
     * Debug line (047): with PYS debug mode on, one console line on page load
     * and one each time an answer changes. Built from Utils.consentGiven(), the
     * same function that decides whether a tag fires.
     */
    var consentDebugLast = '';

    function consentDebugLine( trigger, consentGiven ) {
        if ( !options.debug ) {
            return;
        }
        var gdpr = options.gdpr || {};
        var source = gdpr.source_name || '';
        var label;
        if ( wcaActive() ) {
            var type = wcaType();
            label = 'WP Consent API (' + ( wcaWaiting() ? 'type not set yet' : ( type ? type : ( wcaState.timedOut && wcaOptions().wait_for_type ? 'type not set after 3 s' : 'no type' ) ) ) + ')';
        } else if ( gdpr.consent_magic_integration_enabled ) {
            label = 'ConsentMagic';
        } else if ( gdpr.cookiebot_integration_enabled ) {
            label = 'Cookiebot';
        } else if ( gdpr.cookie_law_info_integration_enabled ) {
            label = 'CookieYes';
        } else if ( gdpr.cookie_notice_integration_enabled ) {
            label = 'Cookie Notice';
        } else if ( gdpr.real_cookie_banner_integration_enabled ) {
            label = 'Real Cookie Banner';
        } else if ( source === 'filters' ) {
            label = 'consent filters';
        } else {
            label = 'no consent solution';
        }

        var tags = [
            [ 'facebook', 'Meta' ], [ 'analytics', 'GA4' ], [ 'google_ads', 'Google Ads' ], [ 'gtm', 'GTM' ],
            [ 'tiktok', 'TikTok' ], [ 'pinterest', 'Pinterest' ], [ 'bing', 'Bing' ], [ 'reddit', 'Reddit' ],
            [ 'openai', 'OpenAI' ], [ 'awin', 'Awin' ]
        ];
        var configured = function ( slug ) {
            var key = slug === 'analytics' ? 'ga' : slug;
            if ( slug === 'awin' ) {
                return !!options.awin;
            }
            var o = options[ key ];
            if ( !o ) {
                return false;
            }
            return !( o.pixelIds && o.pixelIds.length === 0 ) && !( o.trackingIds && o.trackingIds.length === 0 )
                && !( o.conversion_ids && o.conversion_ids.length === 0 );
        };
        var filterKey = function ( slug ) {
            if ( slug === 'gtm' ) {
                return 'analytics_disabled_by_api';
            }
            return slug + '_disabled_by_api';
        };
        var parts = [];
        var noSolution = label === 'no consent solution';
        tags.forEach( function ( t ) {
            if ( !configured( t[ 0 ] ) ) {
                return;
            }
            var answer;
            if ( gdpr.all_disabled_by_api || gdpr[ filterKey( t[ 0 ] ) ] ) {
                answer = 'no (filter)';
            } else if ( wcaActive() && wcaWaiting() && wcaCookieAnswer( t[ 0 ] ) === null ) {
                answer = 'waiting';
            } else if ( consentGiven( t[ 0 ], true ) ) {
                answer = 'yes';
            } else if ( consentGiven( t[ 0 ] ) ) {
                answer = 'limited';
            } else {
                answer = 'no';
            }
            parts.push( t[ 1 ] + ' ' + answer );
        } );
        var cookiesAnswer = consentGiven( 'pys_cookies', true, true ) ? 'yes' : 'no';
        var identityAnswer = gdpr.identity_disabled_by_api ? 'no (filter)' : ( consentGiven( 'identity', true, true ) ? 'yes' : 'no' );
        var line;
        if ( noSolution && parts.every( function ( p ) { return / yes$/.test( p ); } ) ) {
            line = 'all tags yes · PYS cookies ' + cookiesAnswer + ' · Identity data ' + identityAnswer;
        } else {
            line = parts.concat( [ 'PYS cookies ' + cookiesAnswer, 'Identity data ' + identityAnswer ] ).join( ' · ' );
        }
        if ( line === consentDebugLast ) {
            return;
        }
        consentDebugLast = line;
        console.log( '[PYS] Consent – ' + label + ', ' + trigger + ': ' + line );
    }

	var Utils = function (options) {

        var Pinterest = dummyPinterest;

        var Bing = dummyBing;

		var Reddit = dummyReddit;

        var gtag_loaded = false;

        var gtm_loaded = false;

        // The GTM container's consent state is sent once per page load. Two code
        // paths reach it (loadGTMScript() and the gtm_just_data_layer branch of
        // GTM.loadPixel(), which can both run for the same page), and Consent Mode
        // expects a single transition, not a stream of them.
        var gtm_consent_state_pushed = false;

        let isNewSession = checkSession();

        // In-flight pys_get_pbid request. Several code paths call manageCookies()
        // before the first reply lands; one request is enough for all of them.
        var pbidRequest = null;
        // True once a pixel has waited for that reply (or given up on it), so
        // the hold in holdForIdentity() happens at most once per page.
        var pbidSettled = false;
        var PBID_WAIT_MS = 1000;
        // A pys_get_pbid reply that arrived before options.cookie was known
        // (REST mode fills it in, and a consent plugin may call loadPixel()
        // before that). Applied by the next requestPbid() call instead of
        // asking the server again.
        var pbidPendingReply = null;

        var utmTerms = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

        var utmId = ['fbadid', 'gadid', 'padid', 'bingid'];

        let dataLayerName = 'dataLayerPYS';

        let GTMdataLayerName = 'dataLayer';

        function validateEmail(email) {
            var re = /^(([^<>()[\]\\.,;:\s@\"]+(\.[^<>()[\]\\.,;:\s@\"]+)*)|(\".+\"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
            return re.test(email);
        }
        function getDomain(url) {

            url = url.replace(/(https?:\/\/)?(www.)?/i, '');

            if (url.indexOf('/') !== -1) {
                return url.split('/')[0];
            }

            return url;
        }
        function loadPixels() {

            awaitPageServerEvents();

            Utils.refreshAddonPixels();

            if (!options.gdpr.all_disabled_by_api) {

                if (!options.gdpr.facebook_disabled_by_api) {
                    Facebook.loadPixel();
                }

                if (!options.gdpr.analytics_disabled_by_api) {
                    Analytics.loadPixel();
                }

                if (!options.gdpr.analytics_disabled_by_api) {
                    GTM.loadPixel();
                }

                if (!options.gdpr.pinterest_disabled_by_api) {
                    Pinterest.loadPixel();
                }

                if (!options.gdpr.bing_disabled_by_api) {
                    Bing.loadPixel();
                }

                if (!options.gdpr.openai_disabled_by_api) {
                    OpenAI.loadPixel();
                }

	            if (!options.gdpr.reddit_disabled_by_api) {
		            Reddit.loadPixel();
	            }
            }
            if (options.gdpr.consent_magic_integration_enabled && typeof CS_Data !== "undefined") {
                if (typeof CS_Data.cs_google_analytics_consent_mode !== "undefined" && CS_Data.cs_google_analytics_consent_mode == 1) {
                    Analytics.loadPixel();
                }
            }

        }

        function checkSession() {
            // Runs at script load; without js.cookie nothing can be known, and
            // "new session" is the answer every caller already handles.
            if( typeof Cookies === 'undefined' ||
                Cookies.get('pys_start_session') === undefined ||
                Cookies.get('pys_session_limit') === undefined) {
                firstVisit = true;
                return true
            }
            return false

        }

        function getTrafficSource() {

            try {

                let referrer = stripUrlQuery(document.referrer.toString()),
                    source;

                let direct = referrer.length === 0;
                let internal = direct ? false : referrer.indexOf(options.siteUrl) === 0;
                let external = !direct && !internal;

                if (external === false) {
                    source = 'direct';
                } else {
                    source = referrer;
                }

                if (source !== 'direct') {
                    // leave only domain (Issue #70)
                    return getDomain(source);
                } else {
                    return source;
                }

            } catch (e) {
                console.error(e);
                return 'direct';
            }

        }

        /**
         * Return query variables object with where property name is query variable
         * and property value is query variable value.
         */
        function getQueryVars() {

            try {

                var result = {},
                    tmp = [];

                window.location.search
                    .substr(1)
                    .split("&")
                    .forEach(function (item) {

                        tmp = item.split('=');

                        if (tmp.length > 1) {
                            result[tmp[0]] = tmp[1];
                        }

                    });

                return result;

            } catch (e) {
                console.error(e);
                return {};
            }

        }


        /**
         * @param useCurrentUrlFallback Pass false where an empty value is better
         *        than a guess, because a more reliable fallback exists downstream.
         */
        function getLandingPageValue(useCurrentUrlFallback = true) {
            let name = "pys_landing_page"
            if(options.visit_data_model === "last_visit") {
                name = "last_pys_landing_page"
            }
            if(Cookies.get(name) && Cookies.get(name) !== "undefined") {
                return Cookies.get(name);
            }
            // No cookie of our own. The dynamic-options endpoint may still know:
            // it answers per visitor and is never cached, so it is allowed to carry
            // the PHP session copy — which is all a visitor whose cookies a consent
            // manager has blocked ever has. In the HTML this value is always empty,
            // and an empty value means "nothing to say", so this branch is simply
            // skipped unless the endpoint filled it in.
            if ( options.hasOwnProperty( "tracking_analytics" )
                && options.tracking_analytics
                && options.tracking_analytics.TrafficLanding ) {
                return options.tracking_analytics.TrafficLanding;
            }

            // Nobody knows better than the current URL: it is what the cookie would
            // have been set to a moment ago.
            return useCurrentUrlFallback ? window.location.href : "";
        }
        function getTrafficSourceValue() {
            let name = "pysTrafficSource"
            if(options.visit_data_model === "last_visit") {
                name = "last_pysTrafficSource"
            }
            if(Cookies.get(name) && Cookies.get(name) !== "undefined") {
                return Cookies.get(name);
            }
            // See getLandingPageValue(): filled by the dynamic-options endpoint only.
            if ( options.hasOwnProperty( "tracking_analytics" )
                && options.tracking_analytics
                && options.tracking_analytics.TrafficSource ) {
                return options.tracking_analytics.TrafficSource;
            }
            return "";
        }

        function getUTMId(useLast = false) {
            try {
                let cookiePrefix = 'pys_'
                let terms = [];
                if (useLast) {
                    cookiePrefix = 'last_pys_'
                }
                // Fall back to this request's own query string, not to the server
                // options: cached HTML carries whatever the visitor who generated
                // the cache entry arrived with.
                let queryVars = getQueryVars();
                $.each(utmId, function (index, name) {
                    if (Cookies.get(cookiePrefix + name)) {
                        terms[name] = Cookies.get(cookiePrefix + name)
                    }
                    else if(options.hasOwnProperty("tracking_analytics")
                        && options.tracking_analytics
                        && options.tracking_analytics.TrafficUtmsId
                        && options.tracking_analytics.TrafficUtmsId[name]) {
                        terms[name] = filterEmails(options.tracking_analytics.TrafficUtmsId[name])
                    }
                    else if(queryVars.hasOwnProperty(name)) {
                        terms[name] = filterEmails(queryVars[name])
                    }
                });
                return terms;
            } catch (e) {
                console.error(e);
                return [];
            }
        }
        /**
         * Return UTM terms from request query variables or from cookies.
         */
        function getUTMs(useLast = false) {

            try {
                let cookiePrefix = 'pys_'
                if(useLast) {
                    cookiePrefix = 'last_pys_'
                }
                let terms = [];
                // See getUTMId(): the query string, never the server options.
                let queryVars = getQueryVars();
                $.each(utmTerms, function (index, name) {
                    if (Cookies.get(cookiePrefix + name)) {
                        let value = Cookies.get(cookiePrefix + name);
                        terms[name] = filterEmails(value); // do not allow email in request params (Issue #70)
                    }
                    else if(options.hasOwnProperty("tracking_analytics")
                        && options.tracking_analytics
                        && options.tracking_analytics.TrafficUtms
                        && options.tracking_analytics.TrafficUtms[name]) {
                        terms[name] = filterEmails(options.tracking_analytics.TrafficUtms[name])
                    }
                    else if(queryVars.hasOwnProperty(name)) {
                        terms[name] = filterEmails(queryVars[name])
                    }
                });

                return terms;

            } catch (e) {
                console.error(e);
                return [];
            }

        }

        function getDateTime() {
            var dateTime = new Array();
            var date = new Date(),
                days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
                months = ['January', 'February', 'March', 'April', 'May', 'June',
                    'July', 'August', 'September', 'October', 'November', 'December'
                ],
                hours = ['00-01', '01-02', '02-03', '03-04', '04-05', '05-06', '06-07', '07-08',
                    '08-09', '09-10', '10-11', '11-12', '12-13', '13-14', '14-15', '15-16', '16-17',
                    '17-18', '18-19', '19-20', '20-21', '21-22', '22-23', '23-24'
                ];
            dateTime.push(hours[date.getHours()]);
            dateTime.push(days[date.getDay()]);
            dateTime.push(months[date.getMonth()]);
            return dateTime;
        }

        function filterEmails(value) {
            return validateEmail(value) ? undefined : value;
        }

        /*
         * Server copies of browser events: collected for a short window and sent
         * to one endpoint (pys/v1/events) in one request, whatever the platform.
         * Leaving the page sends what is collected with sendBeacon.
         */
        var SERVER_EVENTS_WINDOW_MS = 300;
        var SERVER_EVENTS_MAX = 50;
        var SERVER_EVENTS_PART_BYTES = 24576;
        var SERVER_EVENTS_MAX_BYTES = 65536;
        var SERVER_EVENTS_OFF_KEY = 'pys_events_endpoint_off';
        // Sent at once: a page change usually follows them.
        var SERVER_EVENTS_URGENT = [ 'automatic_event_internal_link', 'automatic_event_outbound_link', 'automatic_event_form' ];
        // Pixels start at different times (consent, identity): page-load
        // events wait for each other, at most this long.
        var SERVER_EVENTS_PAGE_WAIT_MS = 5000;
        // A send delayed by this much or less keeps the window open for itself.
        var SERVER_EVENTS_SHORT_DELAY_MS = 1000;
        // Part of the browser keepalive quota (64 KB) for visible sends; the rest
        // stays for the beacon on the way out.
        var SERVER_EVENTS_KEEPALIVE_BYTES = 32768;
        // A page being replaced rejects its requests just before pagehide.
        var SERVER_EVENTS_FAILED_WAIT_MS = 1000;

        var serverEventsQueue = [];
        var serverEventsTimer = null;
        var serverEventsFirstAt = 0;
        var serverEventsHoldUntil = 0;
        var serverEventsAwaited = {};
        // Pixels that already fired their static events: a consent plugin may load them before loadPixels().
        var serverEventsPageFired = {};
        var serverEventsDelayed = [];
        var serverEventsReleasing = false;
        var serverEventsKeepalive = 0;
        var serverEventsUrgent = false;
        var serverEventsListening = false;
        var serverEventsLeft = false;
        var serverEventsPageHides = 0;
        var serverEventsDisabled = false;

        function byteLength( text ) {
            try {
                return new Blob( [ text ] ).size;
            } catch ( e ) {
                return text.length * 3;
            }
        }

        function serverEventsOff() {
            if ( serverEventsDisabled ) {
                return true;
            }
            try {
                return sessionStorage.getItem( SERVER_EVENTS_OFF_KEY ) === '1';
            } catch ( e ) {
                return false;
            }
        }

        function serverEventsAvailable() {
            return !!options.serverEventsUrl && !!window.fetch && !!window.Blob && !Utils.isBot() && !serverEventsOff();
        }

        // The endpoint is closed (old core, WAF, security plugin): this session
        // uses the platform routes.
        function switchServerEventsOff() {
            serverEventsDisabled = true;
            try {
                sessionStorage.setItem( SERVER_EVENTS_OFF_KEY, '1' );
            } catch ( e ) {}
        }

        function listenServerEvents() {
            if ( serverEventsListening ) {
                return;
            }
            serverEventsListening = true;

            document.addEventListener( 'visibilitychange', function () {
                if ( document.visibilityState === 'hidden' ) {
                    leaveServerEvents();
                }
            } );
            // visibilitychange alone misses some exits, pagehide alone misses
            // a closing browser.
            window.addEventListener( 'pagehide', function () {
                serverEventsLeft = true;
                serverEventsPageHides++;
                leaveServerEvents();
            } );
            window.addEventListener( 'pageshow', function ( e ) {
                if ( e.persisted ) {
                    serverEventsLeft = false;
                    serverEventsKeepalive = 0;
                }
            } );
        }

        // The page may be gone soon: delayed copies go now, with the rest.
        function leaveServerEvents() {
            serverEventsReleasing = true;
            serverEventsDelayed.slice().forEach( sendDelayedServerEvent );
            serverEventsReleasing = false;
            flushServerEvents( true );
        }

        function serverEventPlatform( data ) {
            if ( data.action === 'pys_openai_api_event' && window.pysOpenAIRest ) {
                return 'openai';
            }
            if ( data.action === 'pys_api_event' && data.pixel === 'facebook' && window.pysFacebookRest ) {
                return 'facebook';
            }
            return null;
        }

        function serverEventsHeld() {
            if ( Date.now() >= serverEventsHoldUntil ) {
                return false;
            }
            if ( Object.keys( serverEventsAwaited ).length ) {
                return true;
            }
            return serverEventsDelayed.some( function ( item ) {
                return item.short;
            } );
        }

        function scheduleServerEvents() {
            if ( !serverEventsQueue.length ) {
                return;
            }
            if ( serverEventsTimer ) {
                clearTimeout( serverEventsTimer );
            }
            var at = serverEventsHeld() ? serverEventsHoldUntil : serverEventsFirstAt + SERVER_EVENTS_WINDOW_MS;
            serverEventsTimer = setTimeout( function () {
                serverEventsTimer = null;
                flushServerEvents( false );
            }, Math.max( 0, at - Date.now() ) );
        }

        /**
         * Pixels whose page-load server copies come from the browser: the window
         * stays open until each has fired its static events.
         */
        function awaitPageServerEvents() {
            if ( !serverEventsAvailable() || !options.staticEvents ) {
                return;
            }
            var staticFromBrowser = options.ajaxForServerEvent && options.ajaxForServerStaticEvent;
            [ 'facebook', 'openai', 'pinterest' ].forEach( function ( slug ) {
                var events = options.staticEvents[ slug ];
                if ( serverEventsPageFired[ slug ] || !events || !options[ slug ] || !options[ slug ].serverApiEnabled || !Utils.consentGiven( slug ) ) {
                    return;
                }
                var fromBrowser = staticFromBrowser || Object.keys( events ).some( function ( id ) {
                    return events[ id ].some( function ( event ) {
                        return event.ajaxFire;
                    } );
                } );
                if ( fromBrowser ) {
                    serverEventsAwaited[ slug ] = true;
                }
            } );
            if ( Object.keys( serverEventsAwaited ).length ) {
                serverEventsHoldUntil = Math.max( serverEventsHoldUntil, Date.now() + SERVER_EVENTS_PAGE_WAIT_MS );
                // Events already queued by early pixels wait for the rest too.
                scheduleServerEvents();
            }
        }

        function pageServerEventsFired( slug ) {
            serverEventsPageFired[ slug ] = true;
            if ( serverEventsAwaited[ slug ] ) {
                delete serverEventsAwaited[ slug ];
                scheduleServerEvents();
            }
        }

        function delayServerEvent( json, delay ) {
            var item = { json: json, short: delay <= SERVER_EVENTS_SHORT_DELAY_MS };
            item.timer = setTimeout( function () {
                sendDelayedServerEvent( item );
            }, delay );
            // Only copies the collector carries: the rest go by admin-ajax.
            if ( serverEventPlatform( json ) && serverEventsAvailable() ) {
                serverEventsDelayed.push( item );
                listenServerEvents();
                if ( item.short ) {
                    serverEventsHoldUntil = Math.max( serverEventsHoldUntil, Date.now() + delay + 100 );
                }
            }
        }

        function sendDelayedServerEvent( item ) {
            clearTimeout( item.timer );
            var i = serverEventsDelayed.indexOf( item );
            if ( i !== -1 ) {
                serverEventsDelayed.splice( i, 1 );
            }
            Utils.sendServerAjaxRequest( options.ajaxUrl, item.json );
        }

        /**
         * @param {string}   platform
         * @param {Object}   data     Event fields as the platform route takes them
         * @param {Function} fallback Sends this one event the old way
         * @return {boolean} False when the collector is off: the caller sends the old way
         */
        function queueServerEvent( platform, data, fallback ) {
            if ( !serverEventsAvailable() ) {
                return false;
            }
            listenServerEvents();

            var event = {
                platform: platform,
                event: data.event,
                event_slug: data.event_slug,
                ids: data.ids || [],
                eventID: data.event_id || data.eventID || '',
                // Copied now: callers change their params object after the call.
                data: Utils.clone( data.data || {} ),
                woo_order: data.woo_order || 0,
                edd_order: data.edd_order || 0
            };
            if ( data.order_key ) {
                event.order_key = data.order_key;
            }
            if ( data.url && data.url !== window.location.href ) {
                event.url = data.url;
            }
            if ( data.referrer_url && data.referrer_url !== pageReferrer ) {
                event.referrer_url = data.referrer_url;
            }

            var item = { event: event, fallback: fallback, bytes: byteLength( JSON.stringify( event ) ) };

            // Too big for the endpoint: the platform route has no such limit.
            if ( item.bytes + byteLength( serverEventsBody( [] ) ) > SERVER_EVENTS_MAX_BYTES ) {
                fallback();
                return true;
            }

            if ( !serverEventsQueue.length ) {
                serverEventsFirstAt = Date.now();
            }
            serverEventsQueue.push( item );

            if ( serverEventsReleasing ) {
                return true;
            }

            // Timers are slowed down on a hidden page.
            if ( document.visibilityState === 'hidden' ) {
                flushServerEvents( true );
            } else if ( SERVER_EVENTS_URGENT.indexOf( event.event_slug ) !== -1 ) {
                // All pixels of one click queue in the same task: one request,
                // sent before the page starts to leave.
                if ( !serverEventsUrgent ) {
                    serverEventsUrgent = true;
                    Promise.resolve().then( function () {
                        serverEventsUrgent = false;
                        flushServerEvents( true );
                    } );
                }
            } else {
                scheduleServerEvents();
            }

            return true;
        }

        function serverEventsBody( items ) {
            return JSON.stringify( {
                page: { url: window.location.href, referrer: pageReferrer },
                events: items.map( function ( item ) {
                    return item.event;
                } )
            } );
        }

        function splitServerEvents( items ) {
            var parts = [];
            var part = [];
            var size = byteLength( serverEventsBody( [] ) );
            var base = size;

            items.forEach( function ( item ) {
                if ( part.length && ( part.length >= SERVER_EVENTS_MAX || size + item.bytes + 1 > SERVER_EVENTS_PART_BYTES ) ) {
                    parts.push( part );
                    part = [];
                    size = base;
                }
                part.push( item );
                size += item.bytes + 1;
            } );
            if ( part.length ) {
                parts.push( part );
            }

            return parts;
        }

        /**
         * @param {boolean} leaving The page may be gone before a response comes
         */
        function flushServerEvents( leaving ) {
            if ( serverEventsTimer ) {
                clearTimeout( serverEventsTimer );
                serverEventsTimer = null;
            }
            if ( !serverEventsQueue.length ) {
                return;
            }

            // Taken out now: nothing is sent twice.
            var items = serverEventsQueue.splice( 0 );

            if ( serverEventsOff() ) {
                items.forEach( function ( item ) {
                    item.fallback();
                } );
                return;
            }

            splitServerEvents( items ).forEach( function ( part ) {
                sendServerEventsPart( part, leaving );
            } );
        }

        /**
         * keepalive while our own requests in flight stay within limit: the
         * request lives on if the page goes away. Never sent twice: a rejected
         * promise does not mean the request did not leave (the page going away
         * or a script wrapping fetch rejects it after the send).
         */
        function postServerEvents( body, limit ) {
            var bytes = byteLength( body );
            var keepalive = serverEventsKeepalive + bytes <= limit;
            if ( keepalive ) {
                serverEventsKeepalive += bytes;
            }
            var request = fetch( options.serverEventsUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: body,
                credentials: 'same-origin',
                keepalive: keepalive
            } );
            if ( keepalive ) {
                var release = function () {
                    serverEventsKeepalive = Math.max( 0, serverEventsKeepalive - bytes );
                };
                request.then( release, release );
            }
            return request;
        }

        function sendServerEventsPart( part, leaving ) {
            var body = serverEventsBody( part );

            if ( leaving ) {
                if ( options.useSendBeacon && navigator.sendBeacon && byteLength( body ) <= SERVER_EVENTS_MAX_BYTES ) {
                    try {
                        if ( navigator.sendBeacon( options.serverEventsUrl, new Blob( [ body ], { type: 'application/json' } ) ) ) {
                            return;
                        }
                    } catch ( e ) {}
                }
                postServerEvents( body, SERVER_EVENTS_MAX_BYTES ).catch( function () {} );
                return;
            }

            postServerEvents( body, SERVER_EVENTS_KEEPALIVE_BYTES )
                .then( function ( response ) {
                    onServerEventsResponse( response, part );
                }, function ( e ) {
                    serverEventsFailed( part, e );
                } )
                .catch( function () {} );
        }

        // Blocked by the network (ad blocker on the URL): the request did not go out.
        function serverEventsFailed( part, e ) {
            // Decided a moment later: if the page is going away, that and not the
            // network rejected the request, and the timer never fires or finds it gone.
            var pageHides = serverEventsPageHides;
            setTimeout( function () {
                if ( serverEventsLeft || serverEventsPageHides !== pageHides ) {
                    return;
                }
                if ( options.debug ) {
                    console.log( 'PYS: server events request failed, using the platform routes:', e );
                }
                fallBackServerEvents( part );
            }, SERVER_EVENTS_FAILED_WAIT_MS );
        }

        function fallBackServerEvents( part ) {
            switchServerEventsOff();
            // After pagehide a second copy could follow a beacon already sent.
            if ( !serverEventsLeft ) {
                part.forEach( function ( item ) {
                    item.fallback();
                } );
            }
        }

        function onServerEventsResponse( response, part ) {
            if ( [ 401, 403, 404, 405 ].indexOf( response.status ) !== -1 ) {
                fallBackServerEvents( part );
                return;
            }

            // 429 / 5xx: the old routes would only add load. Rejected and skipped events are not repeated.
            if ( !response.ok || !options.debug ) {
                return;
            }

            response.json().then( function ( answer ) {
                ( answer && answer.results || [] ).forEach( function ( result, i ) {
                    if ( result.status !== 'accepted' && part[ i ] ) {
                        console.log( 'PYS: server event ' + result.status + ( result.code ? ' (' + result.code + ')' : '' ) + ':', part[ i ].event );
                    }
                } );
            } ).catch( function () {} );
        }

        /**
         * PUBLIC API
         */
        return {

            queueServerEvent: queueServerEvent,

            PRODUCT_SIMPLE : 0,
            PRODUCT_VARIABLE : 1,
            PRODUCT_BUNDLE : 2,
            PRODUCT_GROUPED : 3,
            utmTerms : utmTerms,
            utmId : utmId,
            /**
             * True when the visitor is a crawler. Reads the decision made by the inline
             * head script (window.pysIsBot, EventsManager::outputBotDetection()). Its list
             * is narrower than the server's is_user_agent_bot(): no CrawlerDetect.
             * Missing head script (old cached HTML, stripped by an optimizer/CMP) -> false,
             * tracking runs.
             */
            isBot: function () {
                try {
                    return window.pysIsBot === true;
                } catch ( e ) {}

                return false;
            },
            fireEventForAllPixel:function(functionName,events){
                Utils.refreshAddonPixels();

                if (events.hasOwnProperty(Facebook.tag()))
                    Facebook[functionName](events[Facebook.tag()]);
                if (events.hasOwnProperty(Analytics.tag()))
                    Analytics[functionName](events[Analytics.tag()]);
                if (events.hasOwnProperty(Pinterest.tag()))
                    Pinterest[functionName](events[Pinterest.tag()]);
                if (events.hasOwnProperty(Bing.tag()))
                    Bing[functionName](events[Bing.tag()]);
	            if (events.hasOwnProperty(Reddit.tag()))
		            Reddit[functionName](events[Reddit.tag()]);

                if (events.hasOwnProperty(GTM.tag()))
                    GTM[functionName](events[GTM.tag()]);
            },

            /**
             * Re-read the pixels that live in separate plugins.
             */
            refreshAddonPixels: function () {
                Pinterest = Utils.setupPinterestObject();
                Bing = Utils.setupBingObject();
                Reddit = Utils.setupRedditObject();
            },

            /**
             * Is one of ConsentMagic's switches actually on?
             */
            csModeEnabled: function ( value ) {
                return Number( value ) === 1;
            },

            setupPinterestObject: function () {
                Pinterest = window.pys.Pinterest || Pinterest;
                return Pinterest;
            },

            setupBingObject: function () {
                Bing = window.pys.Bing || Bing;
                return Bing;
            },

	        setupRedditObject: function () {
		        Reddit = window.pys.Reddit || Reddit;
		        return Reddit;
	        },

            /**
             * Meta "Sensitive Data", "Don't track search pages": whether this page
             * is a search page. Same patterns and rules as
             * SensitiveData::urlIsSearchPage() in PHP; the browser also checks the
             * URL fragment, which the server never sees. Covers pages served from
             * a cache, where the server did not decide for this URL.
             */
            isSensitiveSearchPage: function (config, loc) {
                if (!config || !config.enabled || !loc) {
                    return false;
                }
                if (typeof config.override === 'boolean') {
                    return config.override;
                }
                var p = config.patterns || {};
                var list = function (value) { return Array.isArray(value) ? value : []; };
                var wildcard = function (pattern, whole) {
                    var re = String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
                    return new RegExp(whole ? '^' + re + '$' : '^' + re, 'i');
                };
                var decode = function (value) {
                    try { return decodeURIComponent(String(value).replace(/\+/g, ' ')); } catch (e) { return String(value); }
                };
                var parse = function (text) {
                    var out = [];
                    String(text || '').split('&').forEach(function (pair) {
                        if (pair === '') { return; }
                        var i = pair.indexOf('=');
                        var name = decode(i === -1 ? pair : pair.slice(0, i));
                        var value = i === -1 ? '' : decode(pair.slice(i + 1));
                        out.push([name.replace(/\[.*$/, ''), value]);
                    });
                    return out;
                };

                var query = parse(String(loc.search || '').replace(/^\?/, ''));
                for (var i = 0; i < query.length; i++) {
                    var name = query[i][0], hasValue = query[i][1].trim() !== '';
                    if (list(p.query_any).indexOf(name) !== -1) { return true; }
                    if (!hasValue) { continue; }
                    if (list(p.query).indexOf(name) !== -1) { return true; }
                    for (var j = 0; j < list(p.extra_params).length; j++) {
                        if (wildcard(p.extra_params[j], true).test(name)) { return true; }
                    }
                }

                var path = decode(String(loc.pathname || ''));
                var segments = path.toLowerCase().split('/').filter(Boolean);
                for (var k = 0; k < list(p.paths).length; k++) {
                    if (segments.indexOf(String(p.paths[k]).toLowerCase()) !== -1) { return true; }
                }
                for (var m = 0; m < list(p.extra_paths).length; m++) {
                    if (wildcard(p.extra_paths[m], false).test(path)) { return true; }
                }

                // `#?s=x`, `#q=x` and hash routes such as `#/search?q=x`
                var fragment = String(loc.hash || '').replace(/^[#?\/!]+/, '');
                var hash = parse(fragment.lastIndexOf('?') === -1 ? fragment : fragment.slice(fragment.lastIndexOf('?') + 1));
                for (var n = 0; n < hash.length; n++) {
                    if (list(p.hash).indexOf(hash[n][0]) !== -1 && hash[n][1].trim() !== '') { return true; }
                }
                return false;
            },

            // Clone all object members to another and return it
            copyProperties: function (from, to) {
                for (var key in from) {
                    if("function" == typeof from[key]) {
                        continue;
                    }
                    to[key] = from[key];
                }
                return to;
            },

            /**
             * Whether the external ID may be requested, stored and sent from the
             * browser: the "identity data" answer under a consent solution, always
             * true without one (options.gdpr is then not defined).
             */
            externalIdConsentGiven: function () {
                if ( typeof options.gdpr === 'undefined' ) {
                    return true;
                }
                if ( options.gdpr.all_disabled_by_api || options.gdpr.identity_disabled_by_api ) {
                    return false;
                }
                return Utils.consentGiven( 'identity', true, true );
            },

            /**
             * Ask PHP for this browser's external_id (single-flight).
             *
             * The cookie keeps the id across a network change, so it is
             * requested whenever external_id is on -- not only when server
             * events go over AJAX. Returns the in-flight jqXHR, or null when no
             * request is warranted (feature off, cookie already there, no
             * Meta pixel).
             */
            requestPbid: function () {
                if (!options.send_external_id || Cookies.get('pbid') || !Facebook.isEnabled()
                    || !Utils.externalIdConsentGiven()) {
                    return null;
                }

                if (!pbidRequest) {
                    var deferred = jQuery.Deferred();

                    var applyReply = function (res) {
                        if (typeof options.cookie === 'undefined') {
                            pbidPendingReply = res;
                            return;
                        }
                        pbidPendingReply = null;
                        if (res && res.success && res.data && res.data.pbid) {
                            // 047: the ID is identity data; it is only requested with consent (externalIdConsentGiven()).
                            if(!(options.cookie.disabled_all_cookie || options.cookie.externalID_disabled_by_api)
                                && !options.gdpr.identity_disabled_by_api && Utils.consentGiven('identity', true, true)){
                                var expires = parseInt(options.external_id_expire || 180);
                                Cookies.set('pbid', res.data.pbid, { expires: expires, path: '/',domain: cookieDomain() });
                            }

                            if(options.hasOwnProperty('facebook')) {
                                options.facebook.advancedMatching = {
                                    ...options.facebook.advancedMatching,  // spread current advancedMatching values
                                    external_id: res.data.pbid
                                };
                            }
                        }
                    };

                    var settle = function (res) {
                        try {
                            applyReply(res);
                        } catch (e) {
                            if (options.debug) console.warn('[PYS] pbid reply:', e);
                        }
                        deferred.resolve(res);
                    };

                    var viaAjax = function () {
                        jQuery.ajax({
                            url: options.ajaxUrl,
                            dataType: 'json',
                            data: {
                                action: 'pys_get_pbid'
                            }
                        }).done(settle).fail(function () {
                            deferred.reject();
                        });
                    };

                    // The head snippet (EventsManager::outputPbidPrefetch()) may
                    // have started this request before public.js was even
                    // downloaded; reuse its reply, and only make our own request
                    // when there is none or it failed.
                    var prefetch = window.pysPbidPrefetch;
                    window.pysPbidPrefetch = null;

                    if (pbidPendingReply && typeof options.cookie !== 'undefined') {
                        applyReply(pbidPendingReply);
                        if (Cookies.get('pbid')) {
                            return null;
                        }
                    }

                    if (prefetch && typeof prefetch.then === 'function') {
                        prefetch.then(settle, viaAjax);
                    } else {
                        viaAjax();
                    }

                    pbidRequest = deferred.promise();
                    pbidRequest.always(function () {
                        pbidRequest = null;
                    });
                }

                return pbidRequest;
            },

            /**
             * Defer `fn` until this browser's external_id is known, or until a
             * short ceiling passes. Returns true when `fn` was deferred (it will
             * be called back), false when the caller may go ahead right now.
             *
             * Pixels read external_id when they initialise. On a first visit the
             * cookie does not exist yet, and the inline value in the page may
             * belong to whoever rendered a cached copy of it; the reply to
             * pys_get_pbid is never cached and names this browser, so the first
             * PageView waits for it. Sites that fetch identity over REST already
             * have the right value by now and do not wait again.
             */
            holdForIdentity: function (fn) {
                if (pbidSettled || !options.send_external_id || Cookies.get('pbid')) {
                    return false;
                }

                if (options.dynamicDataUrl && options.facebook && options.facebook.advancedMatching
                    && options.facebook.advancedMatching.external_id) {
                    return false;
                }

                var request = Utils.requestPbid();
                if (!request) {
                    return false;
                }

                var done = false;
                var finish = function () {
                    if (done) {
                        return;
                    }
                    done = true;
                    pbidSettled = true;
                    fn();
                };

                request.always(finish);
                setTimeout(finish, PBID_WAIT_MS);

                return true;
            },

            manageCookies: function () {

                if ( typeof options.cookie === 'undefined' || Utils.isBot() ) {
                    return;
                }

                // 047: PixelYourSite cookies follow their own category ("necessary" by default).
                if (options.gdpr.cookiebot_integration_enabled && typeof Cookiebot !== 'undefined') {
                    if ( !Utils.consentGiven( 'pys_cookies', true, true ) ) {
                        return;
                    }
                }
                let cm_consent_not_expressed = false;
                if ( options.gdpr.consent_magic_integration_enabled && window.CS_Data !== undefined && window.CS_Data.cs_refresh_after_consent == 1 ) {
                    if ( Cookies.get( 'cs_viewed_cookie_policy' ) === undefined ) {
                        cm_consent_not_expressed = true;
                    }
                }

                // Hand PHP the browser-verified cookie domain, under the same
                // consent gates as every cookie written below it.
                if( !cm_consent_not_expressed && !options.cookie.disabled_all_cookie ) {
                    reportCookieDomain(cookieDomain());
                }

                if( !cm_consent_not_expressed && isNewSession && !options.cookie.disabled_all_cookie && !options.cookie.disabled_start_session_cookie) {
                    let duration = options.last_visit_duration * 60000
                    var now = new Date();
                    now.setTime(now.getTime() + duration);
                    Cookies.set('pys_session_limit', true,{ expires: now, path: '/',domain: cookieDomain() })
                    Cookies.set('pys_start_session', true,{path: '/',domain: cookieDomain()});
                }

                if (!Cookies.get('pbid')) {
                    Utils.requestPbid();
                } else if (Facebook.isEnabled() && Utils.externalIdConsentGiven()){
                    if(Facebook.advancedMatching() && Facebook.advancedMatching().external_id && !(options.cookie.disabled_all_cookie || options.cookie.externalID_disabled_by_api)){
                        let expires = parseInt(options.external_id_expire || 180);
                        Cookies.set('pbid', Facebook.advancedMatching().external_id, { expires: expires, path: '/',domain: cookieDomain() });
                    }
                }

                let expires = parseInt(options.cookie_duration); //  days
                let queryVars = getQueryVars();
                let landing = window.location.href.split('?')[0];
                try {
                    // save data for first visit
                    if(Cookies.get('pys_first_visit') === undefined && (!options.cookie.disabled_all_cookie)) {

                        if(!options.cookie.disabled_first_visit_cookie)
                        {
                            Cookies.set('pys_first_visit', true, { expires: expires, path: '/',domain: cookieDomain() });
                        }
                        else {
                            Cookies.remove('pys_first_visit', { path: '/',domain: cookieDomain() })
                        }

                        if(!options.cookie.disabled_trafficsource_cookie)
                        {
                            Cookies.set('pysTrafficSource', getTrafficSource(), { expires: expires,path: '/',domain: cookieDomain() });
                        }
                        else {
                            Cookies.remove('pysTrafficSource', { path: '/',domain: cookieDomain() })
                        }

                        if(!options.cookie.disabled_landing_page_cookie)
                        {
                            Cookies.set('pys_landing_page',landing,{ expires: expires,path: '/',domain: cookieDomain() });
                        }
                        else {
                            Cookies.remove('pys_landing_page', { path: '/',domain: cookieDomain() })
                        }

                        if(!options.cookie.disabled_utmTerms_cookie)
                        {
                            $.each(utmTerms, function (index, name) {
                                if (queryVars.hasOwnProperty(name)) {
                                    Cookies.set('pys_' + name, queryVars[name], { expires: expires,path: '/',domain: cookieDomain() });
                                } else {
                                    Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                                }
                            });
                        }
                        else {
                            $.each(utmTerms, function (index, name) {
                                Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                            });
                        }

                        if(!options.cookie.disabled_utmId_cookie)
                        {
                            $.each(utmId,function(index,name) {
                                if (queryVars.hasOwnProperty(name)) {
                                    Cookies.set('pys_' + name, queryVars[name], { expires: expires,path: '/',domain: cookieDomain() });
                                } else {
                                    Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                                }
                            })
                        }
                        else {
                            $.each(utmId, function (index, name) {
                                Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                            });
                        }
                    }

                    // save data for last visit if it new session
                    if(isNewSession && (!options.cookie.disabled_all_cookie)) {
                        if(!options.cookie.disabled_trafficsource_cookie)
                        {
                            Cookies.set('last_pysTrafficSource', getTrafficSource(), { expires: expires,path: '/',domain: cookieDomain() });
                        }
                        else {
                            Cookies.remove('last_pysTrafficSource', { path: '/',domain: cookieDomain() })
                        }

                        if(!options.cookie.disabled_landing_page_cookie)
                        {
                            Cookies.set('last_pys_landing_page',landing,{ expires: expires,path: '/',domain: cookieDomain() });
                        }
                        else {
                            Cookies.remove('last_pys_landing_page', { path: '/',domain: cookieDomain() })
                        }

                        if(!options.cookie.disabled_utmTerms_cookie)
                        {
                            $.each(utmTerms, function (index, name) {
                                if (queryVars.hasOwnProperty(name)) {
                                    Cookies.set('last_pys_' + name, queryVars[name], { expires: expires,path: '/',domain: cookieDomain() });
                                } else {
                                    Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                                }
                            });
                        }
                        else {
                            $.each(utmTerms, function (index, name) {
                                Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                            });
                        }

                        if(!options.cookie.disabled_utmId_cookie)
                        {
                            $.each(utmId,function(index,name) {
                                if (queryVars.hasOwnProperty(name)) {
                                    Cookies.set('last_pys_' + name, queryVars[name], { expires: expires,path: '/',domain: cookieDomain() });
                                } else {
                                    Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                                }
                            })
                        }
                        else {
                            $.each(utmId, function (index, name) {
                                Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                            });
                        }

                    }
                    if(options.cookie.disabled_start_session_cookie) {
                        Cookies.remove('pys_start_session', { path: '/',domain: cookieDomain() })
                        Cookies.remove('pys_session_limit', { path: '/',domain: cookieDomain() })
                    }
                    if(options.cookie.disabled_all_cookie)
                    {
                        Cookies.remove('pys_first_visit', { path: '/',domain: cookieDomain() })
                        Cookies.remove('pysTrafficSource', { path: '/',domain: cookieDomain() })
                        Cookies.remove('pys_landing_page', { path: '/',domain: cookieDomain() })
                        Cookies.remove('last_pys_landing_page', { path: '/',domain: cookieDomain() })
                        Cookies.remove('last_pysTrafficSource', { path: '/',domain: cookieDomain() })
                        Cookies.remove('pys_start_session', { path: '/',domain: cookieDomain() })
                        Cookies.remove('pys_session_limit', { path: '/',domain: cookieDomain() })
                        $.each(Utils.utmTerms, function (index, name) {
                            Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                        });
                        $.each(Utils.utmId,function(index,name) {
                            Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                        })
                        $.each(Utils.utmTerms, function (index, name) {
                            Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                        });
                        $.each(Utils.utmId,function(index,name) {
                            Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                        });
                    }
                } catch (e) {
                    console.error(e);
                }
            },
            /**
             * Is this Meta pixel opted into Meta-Enabled Conversion API?
             */
            isMetaEnabledCapiPixel: function (pixelId) {
                var pixels = options.facebook && options.facebook.metaEnabledCapiPixels;
                return Array.isArray(pixels) && pixels.indexOf(pixelId) !== -1;
            },
            /**
             * Generate unique ID
             */
            generateUniqueId : function (event) {
                if(event.eventID.length == 0 || (event.type == "static" && options.ajaxForServerStaticEvent) || (event.type !== "static" && options.ajaxForServerEvent)) {
                    let idKey = event.hasOwnProperty('custom_event_post_id') ? event.custom_event_post_id : event.e_id;
                    if (!uniqueId.hasOwnProperty(idKey)) {
                        uniqueId[idKey] = pys_generate_token();
                    }
                    return uniqueId[idKey];
                }
                else if(event.eventID.length !== 0)
                {
                    return event.eventID;
                }
            },

            // Flatten object for sendBeacon compatibility
            flattenObject: function (obj, prefix = '', res = {}) {
                for (const [key, value] of Object.entries(obj)) {
                    const prefixedKey = prefix
                        ? (Array.isArray(obj) ? `${prefix}[${key}]` : `${prefix}[${key}]`)
                        : key;
                    if (value !== null && typeof value === 'object' && !(value instanceof File)) {
                        this.flattenObject(value, prefixedKey, res);
                    } else {
                        res[prefixedKey] = value;
                    }
                }
                return res;
            },

            isLinkEvent: function ( event ) {
                return event.e_id === 'automatic_event_internal_link' || event.e_id === 'automatic_event_outbound_link';
            },

            // No timer without a delay: a link click may leave the page before it fires.
            sendServerEventAfter: function ( json, delay ) {
                if ( delay > 0 ) {
                    delayServerEvent( json, delay );
                } else {
                    Utils.sendServerAjaxRequest( options.ajaxUrl, json );
                }
            },

            sendServerAjaxRequest : function(url, data) {
                var platform = serverEventPlatform( data );

                if (platform) {
                    var sendAlone = function () {
                        Utils.sendRestAPIRequest(data, platform);
                    };
                    if (!queueServerEvent(platform, data, sendAlone)) {
                        sendAlone();
                    }
                    return;
                }

                // Check if sendBeacon is enabled and supported
                if (options.useSendBeacon && navigator.sendBeacon) {
                    try {
                        // Flatten the data object for sendBeacon compatibility
                        const flattenedData = this.flattenObject(data);
                        const formData = new URLSearchParams();

                        // Convert flattened data to URLSearchParams
                        for (const [key, value] of Object.entries(flattenedData)) {
                            if (value !== null && value !== undefined) {
                                formData.append(key, value);
                            }
                        }

                        // Try to send using sendBeacon
                        const success = navigator.sendBeacon(url, formData);
                        if (success) {
                            return; // Successfully sent via sendBeacon
                        }
                    } catch (e) {
                        // If sendBeacon fails, fall back to jQuery.ajax
                        if (options.debug) {
                            console.log('PYS: sendBeacon failed, falling back to jQuery.ajax:', e);
                        }
                    }
                }

                // Fallback to jQuery.ajax
                jQuery.ajax( {
                    type: 'POST',
                    url: url,
                    data: data,
                    headers: {
                        'Cache-Control': 'no-cache'
                    },
                    success: function () {
                    },
                } );
            },

            sendRestAPIRequest: function (data, platform) {
                let restApiUrl;

                // Get platform-specific REST API configuration
                switch (platform) {
                    case 'facebook':
                        restApiUrl = window.pysFacebookRest ? window.pysFacebookRest.restApiUrl : '/wp-json/pys-facebook/v1/event';
                        break;
                    case 'openai':
                        restApiUrl = window.pysOpenAIRest ? window.pysOpenAIRest.restApiUrl : '/wp-json/pys-openai/v1/event';
                        break;
                    default:
                        console.error('PYS: Unknown platform for REST API:', platform);
                        this.sendAjaxFallback(data);
                        return;
                }

                // Prepare data for REST API
                const restApiData = {
                    event: data.event,
                    event_slug: data.event_slug || '',
                    data: JSON.stringify(data.data || {}),
                    ids: JSON.stringify(data.ids || []),
                    eventID: data.event_id || data.eventID || '',
                    woo_order: data.woo_order || '0',
                    edd_order: data.edd_order || '0',
                    order_key: data.order_key || ''
                };

                const forwardedReferrer = data.referrer_url || pageReferrer;
                if (forwardedReferrer) {
                    restApiData.referrer_url = forwardedReferrer;
                }

                // Variant A: send the actual page URL where the event happened
                // so the server sets event_source_url to this page, not the
                // REST endpoint. PHP applies enable_remove_source_url_params.
                restApiData.event_source_url = data.url || window.location.href;

                // Try to send using sendBeacon first (if enabled)
                if (options.useSendBeacon && navigator.sendBeacon) {
                    try {
                        const formData = new URLSearchParams();
                        for (const [key, value] of Object.entries(restApiData)) {
                            formData.append(key, value);
                        }

                        if (navigator.sendBeacon(restApiUrl, formData)) {
                            return;
                        }
                    } catch (e) {
                        // sendBeacon failed, continue to fetch
                    }
                }

                // Try to send using fetch with REST API
                if (window.fetch) {
                    const headers = {
                        'Content-Type': 'application/json'
                    };

                    fetch(restApiUrl, {
                        method: 'POST',
                        headers: headers,
                        body: JSON.stringify(restApiData)
                    })
                        .then(response => {
                            if (!response.ok) {
                                const err = new Error(platform + ' REST API request failed: ' + response.status);
                                // Server overloaded: admin-ajax would only add load, so do not fall back
                                err.noFallback = [429, 502, 503, 504, 520, 521, 522, 523, 524].indexOf(response.status) !== -1;
                                throw err;
                            }
                        })
                        .catch(error => {
                            if (error && error.noFallback) {
                                if (options.debug) {
                                    console.log('PYS: ' + platform + ' REST API overloaded, AJAX fallback skipped:', error);
                                }
                                return;
                            }
                            // Fallback to AJAX if REST API fails
                            if (options.debug) {
                                console.log('PYS: ' + platform + ' REST API failed, falling back to AJAX:', error);
                            }
                            this.sendAjaxFallback(data);
                        });
                } else {
                    // Fallback to AJAX if fetch is not supported
                    this.sendAjaxFallback(data);
                }
            },



            // Fallback AJAX method
            sendAjaxFallback: function (data) {
                jQuery.ajax({
                    type: 'POST',
                    url: options.ajaxUrl,
                    data: data,
                    headers: {
                        'Cache-Control': 'no-cache'
                    },
                    success: function () {
                    },
                });
            },
            // clone object
            clone: function(obj) {
                var copy;

                // Handle the 3 simple types, and null or undefined
                if (null == obj || "object" != typeof obj) return obj;

                // Handle Date
                if (obj instanceof Date) {
                    copy = new Date();
                    copy.setTime(obj.getTime());
                    return copy;
                }

                // Handle Array
                if (obj instanceof Array) {
                    copy = [];
                    for (var i = 0, len = obj.length; i < len; i++) {
                        if("function" == typeof obj[i]) {
                            continue;
                        }
                        copy[i] = Utils.clone(obj[i]);
                    }
                    return copy;
                }

                // Handle Object
                if (obj instanceof Object) {
                    copy = {};
                    for (var attr in obj) {
                        if (obj.hasOwnProperty(attr)) {
                            if("function" == typeof obj[attr]) {
                                continue;
                            }
                            copy[attr] = Utils.clone(obj[attr]);
                        }
                    }
                    return copy;
                }

                return obj;
            },

            // Returns array of elements with given tag name
            getTagsAsArray: function (tag) {
                return [].slice.call(document.getElementsByTagName(tag));
            },

            getRequestParams: function () {
                return [];
            },

            /**
             * CUSTOM EVENTS
             */

            setupMouseOverClickEvents: function (eventId, triggers) {

                // Non-default binding used to avoid situations when some code in external js
                // stopping events propagation, eg. returns false, and our handler will never called
                document.addEventListener('mouseover', function(event) {
                    var matchedElements = Array.from(document.querySelectorAll(triggers));
                    var clickedElement = event.target;
                    var closestMatch = clickedElement.closest(triggers);
                    if (matchedElements.includes(clickedElement) || closestMatch){
                        if (event.target.classList.contains('pys-mouse-over-' + eventId)) {
                            return true;
                        } else {
                            event.target.classList.add('pys-mouse-over-' + eventId);
                        }

                        Utils.fireTriggerEvent(eventId);
                    }
                });

            },

            setupCSSClickEvents: function (eventId, triggers) {
                // Non-default binding used to avoid situations when some code in external js
                // stopping events propagation, eg. returns false, and our handler will never called
                document.addEventListener('click', function(event) {
                    let matchedElements = Array.from(document.querySelectorAll(triggers)),
                        clickedElement = event.target,
                        closestMatch = clickedElement.closest(triggers);

                    if (matchedElements.includes(clickedElement) || closestMatch){
                        Utils.fireTriggerEvent(eventId);
                    }
                }, true);
            },

            setupURLClickEvents: function () {

                if( !options.triggerEventTypes.hasOwnProperty('url_click') ) {
                    return;
                }
                // Non-default binding used to avoid situations when some code in external js
                // stopping events propagation, eg. returns false, and our handler will never called
                $('a[data-pys-event-id]').onFirst('click', function (evt) {

                    $(this).attr('data-pys-event-id').split(',').forEach(function (eventId) {

                        eventId = parseInt(eventId);

                        if (isNaN(eventId) === false) {
                            Utils.fireTriggerEvent(eventId);
                        }

                    });

                });


            },

            setupScrollPosEvents: function (eventId, triggers) {

                var scrollPosThresholds = {},
                    docHeight = $(document).height() - $(window).height();

                // convert % to absolute positions
                $.each(triggers, function (index, scrollPos) {

                    // convert % to pixels
                    scrollPos = docHeight * scrollPos / 100;
                    scrollPos = Math.round(scrollPos);

                    scrollPosThresholds[scrollPos] = eventId;

                });

                $(document).on("scroll",function () {

                    var scrollPos = $(window).scrollTop();

                    $.each(scrollPosThresholds, function (threshold, eventId) {

                        // position has not reached yes
                        if (scrollPos <= threshold) {
                            return true;
                        }

                        // fire event only once
                        if (eventId === null) {
                            return true;
                        } else {
                            scrollPosThresholds[threshold] = null;
                        }

                        Utils.fireTriggerEvent(eventId);

                    });

                });


            },
            setupCommentEvents : function (eventId,triggers) {
                $('form.comment-form').on("submit",function () {
                    Utils.fireTriggerEvent(eventId);
                });
            },

            /**
             * Events
             */

            fireTriggerEvent: function (eventId) {

                if (!options.triggerEvents.hasOwnProperty(eventId)) {
                    return;
                }

                var event = {};
                var events = options.triggerEvents[eventId];

                if (events.hasOwnProperty('facebook')) {
                    event = Utils.getFormFilledData(events.facebook);
                    Facebook.fireEvent(event.name, event);
                }

                if (events.hasOwnProperty('ga')) {
                    event = Utils.getFormFilledData(events.ga);
                    Analytics.fireEvent(event.name, event);
                }

                if (events.hasOwnProperty('pinterest')) {
                    event = Utils.getFormFilledData(events.pinterest);
                    Pinterest.fireEvent(event.name, event);
                }

                if (events.hasOwnProperty('bing')) {
                    event = Utils.getFormFilledData(events.bing);
                    Bing.fireEvent(event.name, event);
                }

	            if (events.hasOwnProperty('reddit')) {
                    event = Utils.getFormFilledData(events.reddit);
                    Reddit.fireEvent(event.name, event);
	            }

                if (events.hasOwnProperty('openai')) {
                    event = Utils.getFormFilledData(events.openai);
                    OpenAI.fireEvent(event.name, event);
                }

                if (events.hasOwnProperty('gtm')) {
                    event = Utils.getFormFilledData(events.gtm);
                    GTM.fireEvent(event.name, event);
                }
            },

            fireStaticEvents: function (pixel) {

                Utils.refreshAddonPixels();

                if (options.staticEvents.hasOwnProperty(pixel)) {

                    $.each(options.staticEvents[pixel], function (eventName, events) {
                        $.each(events, function (index, eventData) {

                            eventData.fired = eventData.fired || false;

                            if (!eventData.fired) {
                                eventData = Utils.getFormFilledData(eventData);
                                var fired = false;

                                // fire event
                                if ('facebook' === pixel) {
                                    fired = Facebook.fireEvent(eventData.name, eventData);
                                } else if ('ga' === pixel) {
                                    fired = Analytics.fireEvent(eventData.name, eventData);
                                } else if ('pinterest' === pixel) {
                                    fired = Pinterest.fireEvent(eventData.name, eventData);
                                } else if ('bing' === pixel) {
                                    fired = Bing.fireEvent(eventData.name, eventData);
                                } else if ('gtm' === pixel) {
                                    fired = GTM.fireEvent(eventData.name, eventData);
                                } else if ('reddit' === pixel) {
	                                fired = Reddit.fireEvent(eventData.name, eventData);
                                } else if ('openai' === pixel) {
                                    fired = OpenAI.fireEvent(eventData.name, eventData);
                                }

                                // prevent event double event firing
                                eventData.fired = fired;

                            }

                        });
                    });

                }

                pageServerEventsFired( pixel );
            },

            /**
             * Load tag's JS
             *
             * @link: https://developers.google.com/analytics/devguides/collection/gtagjs/
             * @link: https://developers.google.com/analytics/devguides/collection/gtagjs/custom-dims-mets
             */
            loadGoogleTag: function (id) {

                if (!gtag_loaded) {
                    let dataLayerName = this.resolveGaDataLayerName();
                    this.dataLayerName = dataLayerName;
                    (function (window, document, src) {
                        var a = document.createElement('script'),
                            m = document.getElementsByTagName('script')[0];
                        a.async = 1;
                        a.src = src;
                        m.parentNode.insertBefore(a, m);
                    })(window, document, '//www.googletagmanager.com/gtag/js?id=' + id+'&l='+this.dataLayerName);

                    window[dataLayerName] = window[dataLayerName] || [];
                    // Published only so custom client code and third-party snippets
                    // have a gtag() to call. PYS itself must never route through it:
                    // the `||` means an earlier definition (Site Kit, a theme, the
                    // GTM bootstrap) keeps ownership and would point at its own data
                    // layer. Use Utils.gtagPush() instead.
                    window.gtag = window.gtag || function gtag() {
                        window[dataLayerName].push(arguments);
                    };

                    if ( options.google_consent_mode ) {
                        let data = this.resolveConsentValues();

                        // Normally this data layer is ours alone and still empty, so a
                        // `default` is what belongs here. But the GA and GTM scopes
                        // collapse into one layer when their names resolve to the same
                        // value (gtm_dataLayer_name left at 'dataLayerPYS', or the GA
                        // layer set to "Disable name transformation"), and then the GTM
                        // <head> snippet has already written a strict `denied` default
                        // here. Repeating `default` would leave GA denied; `update` is
                        // the documented transition once a default exists.
                        this.pushConsent( dataLayerName, this.layerHasConsentDefault( dataLayerName ) ? 'update' : 'default', data );
                    }

                    Utils.gtagPush('js', new Date());
                    gtag_loaded = true;

                }

            },

            /**
             * Name of the data layer gtag.js is loaded with, see loadGoogleTag().
             * Pure, so it can be resolved before the tag is loaded.
             */
            resolveGaDataLayerName: function () {
                if ( options.hasOwnProperty( 'GATags' ) ) {
                    switch ( options.GATags.ga_datalayer_type ) {
                        case 'default':
                            return 'dataLayerPYS';
                        case 'custom':
                            return options.GATags.ga_datalayer_name;
                        default:
                            return 'dataLayer';
                    }
                }
                return this.dataLayerName || 'dataLayer';
            },

            /**
             * Name of the GTM container's data layer. Mirrors GTM::pys_wp_header_top()
             * in modules/google_gtm/gtm.php — the two must agree, or the <head> consent
             * default and the footer consent update land in different layers. `??`
             * alone is not enough: the option can be saved as an empty string, and
             * window[''] is a silent dead end.
             */
            resolveGtmDataLayerName: function () {
                var name = options.hasOwnProperty( 'gtm' ) ? options.gtm.gtm_dataLayer_name : '';
                return ( typeof name === 'string' && name.length ) ? name : 'dataLayer';
            },

            /**
             * Sends a gtag command (js/config/set/event/consent) to the GA data layer.
             *
             * Deliberately does NOT call window.gtag. That global is created with
             * `window.gtag = window.gtag || ...`, so whoever defined it first owns it:
             * if a theme, Site Kit or the GTM bootstrap got there first, our config
             * and event commands would silently land in their data layer while the
             * gtag.js instance we loaded (&l=<GA layer>) never receives a config —
             * Tag Assistant then reports "Some hits will only be sent after a config
             * command is issued". Pushing the arguments object is exactly what gtag()
             * does internally, so the payload is identical.
             */
            gtagPush: function () {
                var name = this.dataLayerName || this.resolveGaDataLayerName();
                window[ name ] = window[ name ] || [];
                window[ name ].push( arguments );
            },

            /**
             * Whether a send_to value actually points at a destination.
             *
             * gtag('event', name, { send_to: '' }) has no destination, so gtag.js
             * parks the hit until a matching config command appears. Tag Assistant
             * reports that as "Some hits will only be sent after a config command
             * is issued via gtag('config')". Callers must skip the event instead.
             */
            hasSendToTarget: function (target) {
                if (Array.isArray(target)) {
                    return target.length > 0;
                }
                return typeof target === 'string' && target !== '';
            },

            /**
             * Back-compat alias of the old GA-scope consent sender. Exposed through
             * window.pys.Utils, so custom client code may call it. New code uses
             * pushConsent() with an explicit data layer name.
             */
            loadDefaultConsent: function() {
                this.gtagPush.apply( this, arguments );
            },

            /**
             * Sends one Consent Mode command ('default' or 'update') to a named data
             * layer. The single place that writes consent commands.
             *
             * The IIFE is not decoration: gtag() pushes its own `arguments` object,
             * and gtag.js / GTM read the command by index off that object. Pushing a
             * plain array works today but is not what the tag emits, so we reproduce
             * the exact shape — same reason gtm.php builds its <head> command this way.
             */
            pushConsent: function ( layerName, command, values ) {
                if ( !layerName ) {
                    return;
                }
                window[ layerName ] = window[ layerName ] || [];
                ( function () {
                    window[ layerName ].push( arguments );
                } )( 'consent', command, values );
            },

            /**
             * Whether a Consent Mode `default` has already been written to this data
             * layer — by our own <head> snippet, by a consent plugin, or by a third
             * party (Site Kit, a theme). Decides `default` vs `update`: Consent Mode
             * documents exactly one `default` per layer, and a repeated one is not a
             * defined transition. Consent Magic reads the layer the same way
             * (cs-public.js, CS_Consent_Mode.setDefaultConsent).
             */
            layerHasConsentDefault: function ( layerName ) {
                var layer = window[ layerName ];
                if ( !layer || typeof layer.length !== 'number' ) {
                    return false;
                }
                for ( var i = 0; i < layer.length; i++ ) {
                    var item = layer[ i ];
                    // Entries pushed by other integrations are plain objects; indexing
                    // them just yields undefined.
                    if ( item && item[ 0 ] === 'consent' && item[ 1 ] === 'default' ) {
                        return true;
                    }
                }
                return false;
            },

            /**
             * The four Consent Mode signals as PYS currently resolves them. `enabled`
             * is false when consent mode is off for that signal, in which case Google's
             * absence of a value means granted anyway — say so explicitly.
             */
            resolveConsentValues: function () {
                // WP Consent API (047): the visitor's own cookies, never the values
                // printed in a page that may be cached; developer filters still win.
                if ( wcaActive() ) {
                    var live = wcaGoogleFlags();
                    [ 'analytics_storage', 'ad_storage', 'ad_user_data', 'ad_personalization' ].forEach( function ( signal ) {
                        if ( options.gdpr[ signal ] && options.gdpr[ signal ].filter ) {
                            live[ signal ] = options.gdpr[ signal ].value;
                        }
                    } );
                    return live;
                }
                return {
                    'analytics_storage':  options.gdpr.analytics_storage.enabled  ? options.gdpr.analytics_storage.value  : 'granted',
                    'ad_storage':         options.gdpr.ad_storage.enabled         ? options.gdpr.ad_storage.value         : 'granted',
                    'ad_user_data':       options.gdpr.ad_user_data.enabled       ? options.gdpr.ad_user_data.value       : 'granted',
                    'ad_personalization': options.gdpr.ad_personalization.enabled ? options.gdpr.ad_personalization.value : 'granted',
                };
            },

            /**
             * Bing UET ad_storage (read by the Bing add-on 4.2.7.1+), 047.
             */
            resolveBingAdStorage: function () {
                var cm = options.bing && options.bing.consent_mode && options.bing.consent_mode.ad_storage;
                if ( cm && cm.filter ) {
                    return cm.value;
                }
                if ( wcaActive() ) {
                    return wcaAllowedNow( 'bing' ) ? 'granted' : 'denied';
                }
                return cm ? cm.value : 'granted';
            },

            loadGTMScript: function (id = '') {
                // Strip trailing slash to allow both "domain.com" and "domain.com/" inputs.
                const domain = ( options.gtm.gtm_container_domain ?? 'www.googletagmanager.com' ).replace( /\/$/, '' );
                const loader = options.gtm.gtm_container_identifier ?? 'gtm';
                const gtm_auth = options.gtm.gtm_auth ?? '';
                const gtm_preview = options.gtm.gtm_preview ?? '';
                const datalayer_name = this.resolveGtmDataLayerName();

                window[ datalayer_name ] = window[ datalayer_name ] || [];
                window.gtag = window.gtag || function gtag() {
                    window[ datalayer_name ].push( arguments );
                };

                // Send the consent state synchronously before the GTM script tag is
                // inserted, so it is in the dataLayer before GTM processes any events.
                this.pushGTMConsentState( datalayer_name );

                (function(w, d, s, l, i) {
                    w[l] = w[l] || [];
                    w[l].push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
                    const f = d.getElementsByTagName(s)[0];
                    const j = d.createElement(s);
                    const dl = l !== 'dataLayer' ? '&l=' + l : '';
                    j.async = true;

                    // Detect domain format: bare hostname (legacy) vs full URL / relative path (new).
                    // Legacy "www.googletagmanager.com" → prepend https:// and append .js.
                    // New format "/metrics" or "https://custom.com" → use as-is.
                    //   Identifier with extension (e.g. "gtm.js")  → file:   domain/gtm.js?id=
                    //   Identifier without extension (e.g. "g4h25o") → path: domain/g4h25o/?id=
                    const isNewFormat = domain.startsWith( 'http://' )
                                     || domain.startsWith( 'https://' )
                                     || domain.startsWith( '/' );

                    if ( !isNewFormat ) {
                        j.src = 'https://' + domain + '/' + loader + '.js?id=' + i + dl;
                    } else {
                        const hasExtension = loader.includes( '.' );
                        j.src = domain + '/' + loader + ( hasExtension ? '?' : '/?' ) + 'id=' + i + dl;
                    }

                    if (gtm_auth && gtm_preview) {
                        j.src += '&gtm_auth=' + gtm_auth + '&gtm_preview=' + gtm_preview + '&gtm_cookies_win=x';
                    }
                    f.parentNode.insertBefore(j, f);
                })(window, document, 'script', datalayer_name, id);

            },

            /**
             * Back-compat aliases. Both are reachable as window.pys.Utils.* and may be
             * called by custom client code, so they keep working; internally everything
             * goes through pushConsent() / pushGTMConsentState() with an explicit layer
             * name instead of the implicit this.GTMdataLayerName state.
             */
            loadDefaultGTMConsent: function() {
                window[ this.GTMdataLayerName ] = window[ this.GTMdataLayerName ] || [];
                window[ this.GTMdataLayerName ].push( arguments );
            },
            pushGTMConsentDefaults: function( datalayer_name ) {
                this.pushGTMConsentState( datalayer_name );
            },

            /**
             * Sends the GTM container's consent state, once per page load.
             *
             * Called from loadGTMScript() (PYS loads the container itself) and from
             * GTM.loadPixel() when gtm_just_data_layer is on, so the state is sent
             * whichever path runs — and only once when both do.
             *
             * Emits `update`, not a second `default`, whenever a default already sits
             * in the layer. modules/google_gtm/gtm.php writes a strict all-denied
             * default with wait_for_update:500 in <head>, before the container boots;
             * that is correct Consent Mode practice, and it is what makes PYS's own
             * prior-consent gate work — this function runs downstream of
             * Utils.consentGiven('analytics'), so nothing is granted until consent
             * actually exists. What was missing is the other half of the contract:
             * the update that resolves the wait_for_update window. A repeated
             * `default` is not a defined transition and left GTM-managed tags denied.
             */
            pushGTMConsentState: function( datalayer_name ) {
                if ( !options.google_consent_mode || gtm_consent_state_pushed ) {
                    return;
                }

                // A consent management plugin owns the transition: it issues its own
                // update from the user's live choice, while ours carries whatever the
                // cookies said when the page was rendered. Consent Magic diffs against
                // the last consent values in the layer, so a late push from us either
                // suppresses its update or overwrites the choice the user just made.
                // The <head> default already carries the CMP's resolved values.
                if ( options.consent_mode_cmp_active ) {
                    return;
                }

                gtm_consent_state_pushed = true;
                // Kept in sync for the loadDefaultGTMConsent() back-compat alias.
                this.GTMdataLayerName = datalayer_name;
                this.pushConsent(
                    datalayer_name,
                    this.layerHasConsentDefault( datalayer_name ) ? 'update' : 'default',
                    this.resolveConsentValues()
                );
            },

            /**
             * GDPR
             */

            loadPixels: function () {

                if (options.gdpr.ajax_enabled && !options.gdpr.consent_magic_integration_enabled) {

                    // retrieves actual PYS GDPR filters values which allow to avoid cache issues
                    $.get({
                        url: options.ajaxUrl,
                        dataType: 'json',
                        data: {
                            action: 'pys_get_gdpr_filters_values'
                        },
                        success: function (res) {

                            if (res.success) {

                                options.gdpr.all_disabled_by_api = res.data.all_disabled_by_api;
                                options.gdpr.facebook_disabled_by_api = res.data.facebook_disabled_by_api;
                                options.gdpr.analytics_disabled_by_api = res.data.analytics_disabled_by_api;
                                options.gdpr.google_ads_disabled_by_api = res.data.google_ads_disabled_by_api;
                                options.gdpr.pinterest_disabled_by_api = res.data.pinterest_disabled_by_api;
                                options.gdpr.bing_disabled_by_api = res.data.bing_disabled_by_api;
	                            options.gdpr.reddit_disabled_by_api = res.data.reddit_disabled_by_api;
                                options.gdpr.openai_disabled_by_api = res.data.openai_disabled_by_api;
                                options.gdpr.identity_disabled_by_api = res.data.identity_disabled_by_api;

                                options.cookie.externalID_disabled_by_api = res.data.externalID_disabled_by_api;
                                options.cookie.disabled_all_cookie = res.data.disabled_all_cookie;
                                options.cookie.disabled_advanced_form_data_cookie = res.data.disabled_advanced_form_data_cookie;
                                options.cookie.disabled_landing_page_cookie = res.data.disabled_landing_page_cookie;
                                options.cookie.disabled_first_visit_cookie = res.data.disabled_first_visit_cookie;
                                options.cookie.disabled_trafficsource_cookie = res.data.disabled_trafficsource_cookie;
                                options.cookie.disabled_utmTerms_cookie = res.data.disabled_utmTerms_cookie;
                                options.cookie.disabled_utmId_cookie = res.data.disabled_utmId_cookie;
                            }

                            loadPixels();

                        },

                        // Without an answer the values rendered into the page still hold

                        // (the same ones used when this request is switched off); waiting

                        // for it forever used to leave every pixel unloaded, silently.

                        error: function (xhr, status) {

                            if (options.debug) {

                                console.warn('[PYS] pys_get_gdpr_filters_values failed (' + status + '), using page values');

                            }

                            loadPixels();

                        }
                    });

                } else {
                    loadPixels();
                }

            },

            consentGiven: function (pixel, ignoreRestrictedMode, explicit) {

                if ( Utils.isBot() ) {
                    return false;
                }

                /**
                 * WP Consent API (047): GTM has its own category there only.
                 */
                if ( wcaActive() ) {
                    return wcaGiven( pixel, ignoreRestrictedMode, explicit );
                }

                // Everywhere else GTM follows the analytics category, as before.
                if ( pixel === 'gtm' ) {
                    pixel = 'analytics';
                }

                // explicit (047): only a recorded answer counts, never the prior-consent default.
                var prior = !explicit && options.gdpr[pixel + '_prior_consent_enabled'];

                /**
                 * ConsentMagic
                 */
                if ( options.gdpr.consent_magic_integration_enabled && typeof CS_Data !== "undefined" ) {

                    // 047: identity data follows the Meta category; PixelYourSite cookies
                    // ConsentMagic's own "PixelYourSite cookies" category, as before.
                    if ( pixel == 'identity' && typeof CS_Data.cs_script_cat?.identity === 'undefined' ) {
                        return Utils.consentGiven( 'facebook', true, explicit );
                    }
                    if ( pixel == 'pys_cookies' ) {
                        if ( CS_Data.cs_script_cat.pys == CS_Data.cs_necessary_cat_id || CS_Data.cs_script_cat.pys == 0 ) {
                            return true;
                        }
                        return Cookies.get( 'cs_enabled_cookie_term' + CS_Data.test_prefix + '_' + CS_Data.cs_script_cat.pys ) === 'yes';
                    }

                    let test_prefix = CS_Data.test_prefix;
                    if ( !ignoreRestrictedMode && (
                        ( Utils.csModeEnabled( CS_Data.cs_google_consent_mode_enabled ) && ( pixel == 'analytics' || pixel == 'google_ads' ) )
                        || ( Utils.csModeEnabled( CS_Data.cs_meta_ldu_mode ) && pixel == 'facebook' )
                        || ( Utils.csModeEnabled( CS_Data.cs_reddit_ldu_mode ) && pixel == 'reddit' )
                        || ( Utils.csModeEnabled( CS_Data.cs_openai_opt_out_mode ) && pixel == 'openai' )
                        || ( Utils.csModeEnabled( CS_Data.cs_bing_consent_mode?.ad_storage?.enabled ) && pixel == 'bing' )
                    ) ) {
                        if ( Number( CS_Data.cs_cache_enabled ) === 0
                            || ( Utils.csModeEnabled( CS_Data.cs_cache_enabled ) && window.CS_Cache && window.CS_Cache.check_status ) ) {
                            return true;
                        } else {
                            return false;
                        }
                    }

                    if( pixel == 'facebook' && ( CS_Data.cs_script_cat.facebook == 0 || CS_Data.cs_script_cat.facebook == CS_Data.cs_necessary_cat_id ) ) {
                        return true;
                    } else if( pixel == 'bing' && ( CS_Data.cs_script_cat.bing == 0 || CS_Data.cs_script_cat.bing == CS_Data.cs_necessary_cat_id ) ) {
                        return true;
                    } else if( pixel == 'analytics' && ( CS_Data.cs_script_cat.analytics == 0 || CS_Data.cs_script_cat.analytics == CS_Data.cs_necessary_cat_id ) ) {
                        return true;
                    } else if( pixel == 'google_ads' && ( CS_Data.cs_script_cat.gads == 0 || CS_Data.cs_script_cat.gads == CS_Data.cs_necessary_cat_id ) ) {
                        return true;
                    } else if( pixel == 'pinterest' && ( CS_Data.cs_script_cat.pinterest == 0 || CS_Data.cs_script_cat.pinterest == CS_Data.cs_necessary_cat_id ) ) {
                        return true;
                    } else if( pixel == 'tiktok' && ( CS_Data.cs_script_cat.tiktok == 0 || CS_Data.cs_script_cat.tiktok == CS_Data.cs_necessary_cat_id ) ) {
                        return true;
		            } else if( pixel == 'reddit' && ( CS_Data.cs_script_cat?.reddit == 0 || CS_Data.cs_script_cat?.reddit == CS_Data.cs_necessary_cat_id ) ) {
		                return true;
		            } else if( pixel == 'openai' && ( CS_Data.cs_script_cat?.openai == 0 || CS_Data.cs_script_cat?.openai == CS_Data.cs_necessary_cat_id ) ) {
		                return true;
		            }

                    let substring = "cs_enabled_cookie_term",
                        theCookies = document.cookie.split( ';' );

                    for ( let i = 1; i <= theCookies.length; i++ ) {
                        if ( theCookies[ i - 1 ].indexOf( substring ) !== -1 ) {
                            let categoryCookie = theCookies[ i - 1 ].replace( 'cs_enabled_cookie_term' + test_prefix + '_', '' );
                            categoryCookie = Number( categoryCookie.replace( /\D+/g, "" ) );
                            let cs_cookie_val = Cookies.get( 'cs_enabled_cookie_term' + test_prefix + '_' + categoryCookie );

                            if ( categoryCookie === CS_Data.cs_script_cat.facebook && pixel == 'facebook' ) {
                                return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat.bing && pixel == 'bing' ) {
                                return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat.analytics && pixel == 'analytics' ) {
                                return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat.gads && pixel == 'google_ads' ) {
                                return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat.pinterest && pixel == 'pinterest' ) {
                                return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat.tiktok && pixel == 'tiktok' ) {
                                return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat?.reddit && pixel == 'reddit' ) {
	                            return cs_cookie_val == 'yes';
                            } else if ( categoryCookie === CS_Data.cs_script_cat?.openai && pixel == 'openai' ) {
                                return cs_cookie_val == 'yes';
                            }
                        }
                    }

                    return false;
                }

                /**
                 * Real Cookie Banner
                 */
                if(options.gdpr.real_cookie_banner_integration_enabled) {
                    var consentApi = window.consentApi;
                    if (consentApi) {
                        switch (pixel) {
                            case "analytics":
                                return consentApi.consentSync("http", "_ga", "*").cookieOptIn;
                            case "facebook":
                                return consentApi.consentSync("http", "_fbp", "*").cookieOptIn;
                            case "pinterest":
                                return consentApi.consentSync("http", "_pinterest_sess", ".pinterest.com").cookieOptIn;
                            case "bing":
                                return consentApi.consentSync("http", "_uetsid", "*").cookieOptIn;
                            case "openai":
                                return consentApi.consentSync("http", "__oppref", "*").cookieOptIn;
                            case "reddit":
                                return consentApi.consentSync("http", "_rdt_uuid", "*").cookieOptIn;
                            case "identity":
                                // Free has no ad click IDs: identity data follows Meta (047)
                                return consentApi.consentSync("http", "_fbp", "*").cookieOptIn;
                            default:
                                return true;
                        }
                    }
                }

                /**
                 * Cookiebot
                 */
                if (options.gdpr.cookiebot_integration_enabled && typeof Cookiebot !== 'undefined') {

                    var cookiebot_consent_category = options.gdpr['cookiebot_' + pixel + '_consent_category'];

                    // PixelYourSite cookies (047): their own field, "necessary" by default (always granted).
                    if ( pixel === 'pys_cookies' ) {
                        cookiebot_consent_category = cookiebot_consent_category || 'necessary';
                        if ( cookiebot_consent_category === 'necessary' ) {
                            return true;
                        }
                    }
                    if ( pixel === 'identity' ) {
                        cookiebot_consent_category = cookiebot_consent_category || 'marketing';
                    }

                    if (prior) {
                        if (Cookiebot.consented === true || Cookiebot.consent[cookiebot_consent_category]) {
                            return true;
                        }
                    } else {
                        if (Cookiebot.consent[cookiebot_consent_category]) {
                            return true;
                        }
                    }

                    return false;

                }

                /**
                 * Cookie Notice
                 */
                if (options.gdpr.cookie_notice_integration_enabled && typeof cnArgs !== 'undefined') {

                    // PixelYourSite cookies are written on every page, as before (047).
                    if ( pixel === 'pys_cookies' ) {
                        return true;
                    }

                    var cn_cookie = Cookies.get(cnArgs.cookieName);

                    if (prior) {
                        if (typeof cn_cookie === 'undefined' || cn_cookie === 'true') {
                            return true;
                        }
                    } else {
                        if (cn_cookie === 'true') {
                            return true;
                        }
                    }

                    return false;

                }

                /**
                 * Cookie Law Info
                 */
                if (options.gdpr.cookie_law_info_integration_enabled) {
                    // "necessary" (the PixelYourSite cookies' default, 047) is always granted.
                    if ( getCookieYesCategory( pixel ) === 'necessary' ) {
                        return true;
                    }
                    var cli_cookie = Cookies.get('cookieyes-consent') ?? Cookies.get('wt_consent') ?? Cookies.get('viewed_cookie_policy');
                    if (prior) {
                        if (typeof cli_cookie === 'undefined') return true;
                        if (
                            cli_cookie &&
                            (cli_cookie === Cookies.get('cookieyes-consent') || cli_cookie === Cookies.get('wt_consent'))
                        ) {
                            if (getCookieYes(getCookieYesCategory(pixel)) === 'yes') {
                                return true;
                            }
                        } else if (cli_cookie && cli_cookie === Cookies.get('viewed_cookie_policy')) {
                            if (Cookies.get('viewed_cookie_policy') === 'yes') {
                                return true;
                            }
                        }
                    } else {
                        if (
                            cli_cookie &&
                            (cli_cookie === Cookies.get('cookieyes-consent') || cli_cookie === Cookies.get('wt_consent'))
                        ) {
                            if (getCookieYes(getCookieYesCategory(pixel)) === 'yes') {
                                return true;
                            }
                        } else if (cli_cookie && cli_cookie === Cookies.get('viewed_cookie_policy')) {
                            if (Cookies.get('viewed_cookie_policy') === 'yes') {
                                return true;
                            }
                        }
                    }
                    return false;
                }

                return true;

            },

            setupGdprCallbacks: function () {
                /**
                 * ConsentMagic
                 */
                if (options.gdpr.consent_magic_integration_enabled && typeof CS_Data !== "undefined") {
                    let test_prefix = CS_Data.test_prefix,
                        cs_refresh_after_consent = false,
                        substring = "cs_enabled_cookie_term";

                    if (CS_Data.cs_refresh_after_consent == 1) {
                        cs_refresh_after_consent = CS_Data.cs_refresh_after_consent;
                    }

                    let consent_actions = function () {
                        let theCookies = document.cookie.split( ';' );

                        let consent = {
                            facebook: true,
                            ga: true,
                            google_ads: true,
                            tiktok: true,
                            bing: true,
                            pinterest: true,
                            gtm: true,
	                        reddit: true,
                        };

                        for (let i = 1 ; i <= theCookies.length; i++) {
                            if (theCookies[i-1].indexOf(substring) !== -1) {
                                let categoryCookie = theCookies[i-1].replace('cs_enabled_cookie_term'+test_prefix+'_','');
                                categoryCookie = Number(categoryCookie.replace(/\D+/g,""));
                                let cs_cookie_val = Cookies.get('cs_enabled_cookie_term'+test_prefix+'_'+categoryCookie);
                                if(cs_cookie_val == 'yes') {
                                    if ( ( categoryCookie === CS_Data.cs_script_cat.facebook ) || Utils.csModeEnabled( CS_Data.cs_meta_ldu_mode ) ) {
                                        Facebook.loadPixel();
                                    }

                                    if ( categoryCookie === CS_Data.cs_script_cat.bing || Utils.csModeEnabled( CS_Data.cs_bing_consent_mode?.ad_storage?.enabled ) ) {
                                        Bing.loadPixel();
                                    }

                                    if (categoryCookie === CS_Data.cs_script_cat.analytics || (typeof CS_Data.cs_google_analytics_consent_mode !== "undefined" && CS_Data.cs_google_analytics_consent_mode == 1)) {

                                        Analytics.loadPixel();
                                    }

                                    if (categoryCookie === CS_Data.cs_script_cat.pinterest) {
                                        Pinterest.loadPixel();
                                    }

	                                if ( ( categoryCookie === CS_Data.cs_script_cat.reddit ) || Utils.csModeEnabled( CS_Data.cs_reddit_ldu_mode ) ) {
		                                Reddit.loadPixel();
	                                }

	                                if ( ( categoryCookie === CS_Data.cs_script_cat.openai ) || Utils.csModeEnabled( CS_Data.cs_openai_opt_out_mode ) ) {
		                                OpenAI.loadPixel();
	                                }
                                } else {
                                    if ( ( categoryCookie === CS_Data.cs_script_cat.facebook ) && ! Utils.csModeEnabled( CS_Data.cs_meta_ldu_mode ) ) {
                                        Facebook.disable();
                                        consent.facebook = false;
                                    }

                                    if ( categoryCookie === CS_Data.cs_script_cat.bing && ! Utils.csModeEnabled( CS_Data.cs_bing_consent_mode?.ad_storage?.enabled ) ) {
                                        Bing.disable();
                                        consent.bing = false;
                                    }
                                    if (categoryCookie === CS_Data.cs_script_cat.analytics && (typeof CS_Data.cs_google_analytics_consent_mode == "undefined" || CS_Data.cs_google_analytics_consent_mode == 0)) {
                                        Analytics.disable();
                                        consent.ga = false;
                                        consent.gtm = false;
                                    }

                                    if (categoryCookie === CS_Data.cs_script_cat.pinterest) {
                                        Pinterest.disable();
                                        consent.pinterest = false;
                                    }

	                                if ( ( categoryCookie === CS_Data.cs_script_cat.reddit ) && ! Utils.csModeEnabled( CS_Data.cs_reddit_ldu_mode ) ) {
		                                Reddit.disable();
		                                consent.reddit = false;
	                                }

	                                if ( ( categoryCookie === CS_Data.cs_script_cat.openai ) && ! Utils.csModeEnabled( CS_Data.cs_openai_opt_out_mode ) ) {
		                                OpenAI.disable();
		                                consent.openai = false;
	                                }

                                    if ( categoryCookie === CS_Data.cs_script_cat?.openai ) {
                                        OpenAI.disable();
                                        consent.openai = false;
                                    }
                                }
                                if (Cookies.get('cs_enabled_advanced_matching') == 'yes') {
                                    Facebook.loadPixel();
                                }
                            }
                        }
                        Utils.setupGDPRData( consent );
                    }

                    if (!cs_refresh_after_consent) {
                        consent_actions();

                        $(document).on('click','.cs_action_btn',function(e) {
                            e.preventDefault();

                            let consent = {
                                facebook: true,
                                ga: true,
                                bing: true,
                                pinterest: true,
                                gtm: true,
	                            reddit: true,
                            };

                            let elm = $(this),
                                button_action = elm.attr('data-cs_action');

                            if(button_action === 'allow_all') {
                                Facebook.loadPixel();
                                Bing.loadPixel();
                                Analytics.loadPixel();
                                Pinterest.loadPixel();
	                            Reddit.loadPixel();

                                consent.facebook = true;
                                consent.bing = true;
                                consent.ga = true;
                                consent.pinterest = true;
	                            consent.reddit = true;
                                consent.gtm = true;

                                Utils.setupGDPRData( consent );
                            } else if ( button_action === 'disable_all' ) {
                                if ( ! Utils.csModeEnabled( CS_Data.cs_meta_ldu_mode ) ) {
                                    Facebook.disable();
                                    consent.facebook = false;
                                }

                                if ( ! Utils.csModeEnabled( CS_Data.cs_bing_consent_mode?.ad_storage?.enabled ) ) {
                                    Bing.disable();
                                    consent.bing = false;
                                }

                                if ( CS_Data.cs_google_analytics_consent_mode == 0 || typeof CS_Data.cs_google_analytics_consent_mode == "undefined" ) {
                                    Analytics.disable();
                                    consent.ga = false;
                                    consent.gtm = false;
                                }

	                            if ( ! Utils.csModeEnabled( CS_Data.cs_reddit_ldu_mode ) ) {
		                            Reddit.disable();
		                            consent.reddit = false;
	                            }

                                Pinterest.disable();
                                consent.pinterest = false;
                                OpenAI.disable();
                                consent.openai = false;
                                Utils.setupGDPRData( consent );
                            } else if ( button_action === 'cs_confirm' ) {
                                consent_actions();
                            }
                        });
                    }
                }
                /**
                 * Real Cookie Banner
                 */
                if(options.gdpr.real_cookie_banner_integration_enabled) {
                    let consentApi = window.consentApi;
                    if (consentApi) {
                        consentApi.consent("http", "_ga", "*")
                            .then(Analytics.loadPixel.bind(Analytics), Analytics.disable.bind(Analytics));
                        consentApi.consent("http", "_fbp", "*")
                            .then(Facebook.loadPixel.bind(Facebook), Facebook.disable.bind(Facebook));
                        consentApi.consent("http", "_pinterest_sess", ".pinterest.com")
                            .then(Pinterest.loadPixel.bind(Pinterest), Pinterest.disable.bind(Pinterest));
                        consentApi.consent("http", "_uetsid", "*")
                            .then(Bing.loadPixel.bind(Bing), Bing.disable.bind(Bing));
                        consentApi.consent("http", "__oppref", "*")
                            .then(OpenAI.loadPixel.bind(OpenAI), OpenAI.disable.bind(OpenAI));
                        consentApi.consent("http", "_rdt_uuid", "*")
                            .then(Reddit.loadPixel.bind(Reddit), Reddit.disable.bind(Reddit));

                        let consent = {
                            facebook: true,
                            ga: true,
                            bing: true,
                            pinterest: true,
                            openai: true,
                            reddit: true,
                            gtm: true,
                        };

                        if (!consentApi.consentSync("http", "_ga", "*").cookieOptIn) {
                            consent.ga = false;
                            consent.gtm = false;
                        }
                        if (!consentApi.consentSync("http", "_fbp", "*").cookieOptIn) {
                            consent.facebook = false;
                        }
                        if (!consentApi.consentSync("http", "_pinterest_sess", ".pinterest.com").cookieOptIn) {
                            consent.pinterest = false;
                        }
                        if (!consentApi.consentSync("http", "_uetsid", "*").cookieOptIn) {
                            consent.bing = false;
                        }
                        if (!consentApi.consentSync("http", "__oppref", "*").cookieOptIn) {
                            consent.openai = false;
                        }
                        if (!consentApi.consentSync("http", "_rdt_uuid", "*").cookieOptIn) {
                            consent.reddit = false;
                        }
                        Utils.setupGDPRData( consent );
                    }
                }
                /**
                 * Cookiebot
                 */
                if (options.gdpr.cookiebot_integration_enabled && typeof Cookiebot !== 'undefined') {

                    window.addEventListener("CookiebotOnConsentReady", function() {

                        let consent = {
                            facebook: true,
                            ga: true,
                            bing: true,
                            pinterest: true,
                            gtm: true,
                        };

                        Utils.manageCookies();
                        if (Cookiebot.consent.marketing) {
                            Facebook.loadPixel();
                            Bing.loadPixel();
                            Pinterest.loadPixel();

                            consent.facebook = true;
                            consent.bing = true;
                            consent.pinterest = true;
                        }
                        if (Cookiebot.consent.statistics) {
                            Analytics.loadPixel();

                            consent.ga = true;
                            consent.gtm = true;
                        }
                        if (!Cookiebot.consent.marketing) {
                            Facebook.disable();
                            Pinterest.disable();
                            Bing.disable();

                            consent.facebook = false;
                            consent.bing = false;
                            consent.pinterest = false;
                        }
                        if (!Cookiebot.consent.statistics) {
                            Analytics.disable();

                            consent.ga = false;
                            consent.gtm = false;
                        }

                        // 047 (094 in Pro): OpenAI and Reddit follow their own Cookiebot categories.
                        consent.openai = !!Cookiebot.consent[ options.gdpr.cookiebot_openai_consent_category || 'marketing' ];
                        consent.openai ? OpenAI.loadPixel() : OpenAI.disable();
                        consent.reddit = !!Cookiebot.consent[ options.gdpr.cookiebot_reddit_consent_category || 'marketing' ];
                        consent.reddit ? Reddit.loadPixel() : Reddit.disable();

                        Utils.setupGDPRData( consent );
                    });

                }

                /**
                 * Cookie Notice
                 */
                if (options.gdpr.cookie_notice_integration_enabled) {

                    // Cookie Notice stops the button click from bubbling, so listen to its own
                    // event: it follows every answer (buttons, close icon, scroll, outside click).
                    document.addEventListener('setCookieNotice', function (e) {

                        let consent = {};

                        if (e.detail && e.detail.value === 'true') {
                            Facebook.loadPixel();
                            Analytics.loadPixel();
                            Pinterest.loadPixel();
                            Bing.loadPixel();
                            OpenAI.loadPixel();
                            Reddit.loadPixel();

                            consent = {
                                facebook: true,
                                ga: true,
                                bing: true,
                                pinterest: true,
                                openai: true,
                                reddit: true,
                                gtm: true,
                            };
                        } else {
                            Facebook.disable();
                            Analytics.disable();
                            Pinterest.disable();
                            Bing.disable();
                            OpenAI.disable();
                            Reddit.disable();

                            consent = {
                                facebook: false,
                                ga: false,
                                bing: false,
                                pinterest: false,
                                openai: false,
                                reddit: false,
                                gtm: false,
                            };
                        }

                        Utils.setupGDPRData( consent );
                    });

                    $(document).onFirst('click', '.cn-revoke-cookie', function () {
                        Facebook.disable();
                        Analytics.disable();
                        Pinterest.disable();
                        Bing.disable();
                        OpenAI.disable();
                        Reddit.disable();

                        let consent = {
                            facebook: false,
                            ga: false,
                            bing: false,
                            pinterest: false,
                            openai: false,
                            reddit: false,
                            gtm: false,
                        };
                        Utils.setupGDPRData( consent );

                    });

                }

                /**
                 * Cookie Law Info
                 */
                if (options.gdpr.cookie_law_info_integration_enabled) {

                    // The visitor's per-category answer, as stored by CookieYes / WebToffee.
                    const applyCookieYesConsent = function (clicked) {
                        const analytics = getCookieYes(getCookieYesCategory('analytics')) === 'yes';
                        const ads = getCookieYes(getCookieYesCategory('facebook')) === 'yes';
                        // A button click is a choice. An event may also report the initial state
                        // (no choice yet, empty `action`): do not switch off pixels that run before consent.
                        const explicit = clicked === true || getCookieYes('action') === 'yes';

                        ads ? Facebook.loadPixel() : explicit && Facebook.disable();
                        analytics ? Analytics.loadPixel() : explicit && Analytics.disable();
                        ads ? Pinterest.loadPixel() : explicit && Pinterest.disable();
                        ads ? Bing.loadPixel() : explicit && Bing.disable();
                        ads ? OpenAI.loadPixel() : explicit && OpenAI.disable();
                        ads ? Reddit.loadPixel() : explicit && Reddit.disable();

                        if ( Utils.consentGiven( 'pys_cookies', true, true ) ) {
                            Utils.manageCookies();
                        }

                        Utils.setupGDPRData({
                            facebook: ads,
                            ga: analytics,
                            bing: ads,
                            pinterest: ads,
                            gtm: analytics,
                            openai: ads,
                            reddit: ads,
                        });
                    };
                    document.addEventListener('cookieyes_consent_update', applyCookieYesConsent);
                    // WebToffee 3.x has its own event and none of the buttons below;
                    // wt_consent is already written when it fires.
                    document.addEventListener('wcc_consent_update', applyCookieYesConsent);

                    // Older banners write their cookie after our handler, so wait for it.
                    // No CookieYes cookie afterwards means legacy mode: all or nothing.
                    const onCookieYesClick = function (legacy) {
                        setTimeout(function () {
                            if (typeof (Cookies.get('cookieyes-consent') ?? Cookies.get('wt_consent')) !== 'undefined') {
                                applyCookieYesConsent(true);
                            } else {
                                legacy();
                            }
                        }, 300);
                    };

                    $(document).onFirst('click', '#wt-cli-accept-all-btn,#cookie_action_close_header', function () {
                        onCookieYesClick(function () {
                            if (Cookies.get('viewed_cookie_policy') === 'yes') {
                                Utils.manageCookies();
                            }
                            Facebook.loadPixel();
                            Analytics.loadPixel();
                            Pinterest.loadPixel();
                            Bing.loadPixel();
                            OpenAI.loadPixel();
                            Reddit.loadPixel();
                            Utils.setupGDPRData({
                                facebook: true,
                                ga: true,
                                bing: true,
                                pinterest: true,
                                gtm: true,
                                openai: true,
                                reddit: true,
                            });
                        });
                    });

                    $(document).onFirst('click', '#cookie_action_close_header_reject', function () {
                        onCookieYesClick(function () {
                            Facebook.disable();
                            Analytics.disable();
                            Pinterest.disable();
                            Bing.disable();
                            OpenAI.disable();
                            Reddit.disable();
                            Utils.setupGDPRData({
                                facebook: false,
                                ga: false,
                                bing: false,
                                pinterest: false,
                                gtm: false,
                                openai: false,
                                reddit: false,
                            });
                        });
                    });
                }

                /**
                 * WP Consent API (047)
                 */
                if ( wcaActive() ) {
                    var wcaQueued = false;
                    var wcaCookiesGiven = Utils.consentGiven( 'pys_cookies', true, true );
                    var wcaIdentityGiven = Utils.consentGiven( 'identity', true, true );

                    var wcaApply = function ( trigger ) {
                        wcaQueued = false;
                        wcaRememberType();

                        if ( !wcaWaiting() ) {
                            var off = function ( key ) {
                                return options.gdpr.all_disabled_by_api || options.gdpr[ key + '_disabled_by_api' ];
                            };
                            var toggle = function ( tag, pixel, key ) {
                                if ( !off( key ) && Utils.consentGiven( pixel ) ) {
                                    tag.loadPixel();
                                } else {
                                    tag.disable();
                                }
                            };
                            toggle( Facebook, 'facebook', 'facebook' );
                            toggle( Analytics, 'analytics', 'analytics' );
                            toggle( GTM, 'gtm', 'analytics' );
                            toggle( Pinterest, 'pinterest', 'pinterest' );
                            toggle( Bing, 'bing', 'bing' );
                            toggle( OpenAI, 'openai', 'openai' );
                            toggle( Reddit, 'reddit', 'reddit' );

                            var flags = Utils.resolveConsentValues();
                            var layers = [ Utils.dataLayerName || Utils.resolveGaDataLayerName() ];
                            if ( options.gtm ) {
                                layers.push( Utils.resolveGtmDataLayerName() );
                            }
                            layers.forEach( function ( layer, i ) {
                                if ( layer && layers.indexOf( layer ) === i && Utils.layerHasConsentDefault( layer ) ) {
                                    // skip when the layer's last consent command already says this
                                    var l = window[ layer ], last = null;
                                    for ( var j = l.length; j--; ) {
                                        if ( l[ j ] && l[ j ][ 0 ] === 'consent' ) {
                                            last = l[ j ];
                                            break;
                                        }
                                    }
                                    var same = last && [ 'analytics_storage', 'ad_storage', 'ad_user_data', 'ad_personalization' ].every( function ( k ) {
                                        return last[ 2 ] && last[ 2 ][ k ] === flags[ k ];
                                    } );
                                    if ( !same ) {
                                        Utils.pushConsent( layer, 'update', flags );
                                    }
                                }
                            } );
                            if ( window.uetq && options.bing && options.bing.consent_mode && options.bing.consent_mode.ad_storage.enabled ) {
                                window.uetq.push( 'consent', 'update', { 'ad_storage': Utils.resolveBingAdStorage() } );
                            }

                            var cookiesNow = Utils.consentGiven( 'pys_cookies', true, true );
                            if ( cookiesNow && !wcaCookiesGiven ) {
                                Utils.manageCookies();
                            }
                            wcaCookiesGiven = cookiesNow;

                            var identityNow = Utils.consentGiven( 'identity', true, true );
                            if ( identityNow && !wcaIdentityGiven ) {
                                Utils.requestPbid();
                            }
                            wcaIdentityGiven = identityNow;
                        }

                        consentDebugLine( trigger, Utils.consentGiven );
                    };

                    var wcaQueue = function ( trigger ) {
                        if ( wcaQueued ) {
                            return;
                        }
                        wcaQueued = true;
                        setTimeout( function () {
                            wcaApply( trigger );
                        }, 0 );
                    };

                    document.addEventListener( 'wp_listen_for_consent_change', function () {
                        wcaQueue( 'banner change' );
                    } );
                    document.addEventListener( 'wp_consent_api_status_change_service', function () {
                        wcaQueue( 'banner change' );
                    } );
                    document.addEventListener( 'wp_consent_type_defined', function () {
                        wcaState.typeSeen = true;
                        wcaQueue( 'consent type defined' );
                    } );

                    if ( wcaWaiting() ) {
                        wcaState.timer = setTimeout( function () {
                            wcaState.timedOut = true;
                            wcaQueue( 'type not set after 3 s' );
                        }, 3000 );
                    } else {
                        wcaRememberType();
                    }
                }

                consentDebugLine( 'page load', Utils.consentGiven );

            },

            setupGDPRData: function ( consent ) {
                // 047: identity data and PixelYourSite cookies, read live.
                if ( consent && typeof consent === 'object' ) {
                    if ( typeof consent.identity === 'undefined' ) {
                        consent.identity = Utils.consentGiven( 'identity', true, true );
                    }
                    if ( typeof consent.pys_cookies === 'undefined' ) {
                        consent.pys_cookies = Utils.consentGiven( 'pys_cookies', true, true );
                    }
                    // Identity data just allowed: the external ID cookie can be stored now.
                    if ( consent.identity && !options.gdpr.identity_disabled_by_api ) {
                        Utils.requestPbid();
                    }
                }
                setTimeout( function () {
                    consentDebugLine( 'banner change', Utils.consentGiven );
                }, 0 );
                consent = window.btoa( JSON.stringify( consent ) );
                Cookies.set( 'pys_consent', consent, { expires: 365, path: '/', domain: cookieDomain() } );
            },

            /**
             * DOWNLOAD DOCS
             */

            getLinkExtension: function (link) {

                // Remove anchor, query string and everything before last slash
                link = link.substring(0, (link.indexOf("#") === -1) ? link.length : link.indexOf("#"));
                link = link.substring(0, (link.indexOf("?") === -1) ? link.length : link.indexOf("?"));
                link = link.substring(link.lastIndexOf("/") + 1, link.length);

                // If there's a period left in the URL, then there's a extension
                if (link.length > 0 && link.indexOf('.') !== -1) {
                    link = link.substring(link.indexOf(".") + 1); // Remove everything but what's after the first period
                    return link;
                } else {
                    return "";
                }
            },

            getLinkFilename: function (link) {

                // Remove anchor, query string and everything before last slash
                link = link.substring(0, (link.indexOf("#") === -1) ? link.length : link.indexOf("#"));
                link = link.substring(0, (link.indexOf("?") === -1) ? link.length : link.indexOf("?"));
                link = link.substring(link.lastIndexOf("/") + 1, link.length);

                // If there's a period left in the URL, then there's a extension
                if (link.length > 0 && link.indexOf('.') !== -1) {
                    return link;
                } else {
                    return "";
                }
            },
            /**
             * Enrich
             */
            isCheckoutPage: function () {
                return $('body').hasClass('woocommerce-checkout') || document.querySelector('.woocommerce-checkout') ||
                    $('body').hasClass('edd-checkout');
            },
            addCheckoutFields : function() {
                var utm = "";
                var utms = getUTMs()

                $.each(utmTerms, function (index, name) {
                    if(index > 0) {
                        utm+="|";
                    }
                    utm+=name+":"+utms[name];
                });
                var utmIdList = "";
                var utmsIds = getUTMId()
                $.each(utmId, function (index, name) {
                    if(index > 0) {
                        utmIdList+="|";
                    }
                    utmIdList+=name+":"+utmsIds[name];
                });
                var utmIdListLast = "";
                var utmsIdsLast = getUTMId(true)
                $.each(utmId, function (index, name) {
                    if(index > 0) {
                        utmIdListLast+="|";
                    }
                    utmIdListLast+=name+":"+utmsIdsLast[name];
                });


                var utmLast = "";
                var utmsLast = getUTMs(true)
                $.each(utmTerms, function (index, name) {
                    if(index > 0) {
                        utmLast+="|";
                    }
                    utmLast+=name+":"+utmsLast[name];
                });

                var dateTime = getDateTime();
                // No current-URL fallback here: an empty field lets
                // EnrichOrder::getRequestValue() use its own server-side default,
                // which is the visit data from the PHP session — more reliable than
                // the checkout URL. The checkout page is never HTML-cached, so
                // reading the session there is safe.
                var landing = getLandingPageValue(false);
                var lastLanding = getLandingPageValue(false);
                var trafic = getTrafficSourceValue();
                var lastTrafic = getTrafficSourceValue();

                var $form = null;
                if($('body').hasClass('woocommerce-checkout')) {
                    $form = $("form.woocommerce-checkout");
                } else {
                    $form = $("#edd_purchase_form");
                }
                var inputs = {'pys_utm':utm,
                    'pys_utm_id':utmIdList,
                    'pys_browser_time':dateTime.join("|"),
                    'pys_landing':landing,
                    'pys_source':trafic,
                    'pys_order_type': $(".wcf-optin-form").length > 0 ? "wcf-optin" : "normal",

                    'last_pys_landing':lastLanding,
                    'last_pys_source':lastTrafic,
                    'last_pys_utm':utmLast,
                    'last_pys_utm_id':utmIdListLast,
                }

                Object.keys(inputs).forEach(function(key,index) {
                    $form.append("<input type='hidden' name='"+key+"' value='"+inputs[key]+"' /> ");
                });


            },
            getAdvancedFormData: function () {
                let dataStr = Cookies.get("pys_advanced_form_data");
                if(dataStr === undefined) {
                    return {'first_name':"",'last_name':"",'email':"",'phone':""};
                } else {
                    return JSON.parse(dataStr);
                }
            },

            /**
             * Advanced Matching that the server is no longer allowed to render.
             *
             * Page HTML can be served out of a shared cache, so the server
             * leaves the visitor's own email, phone and name out of pysOptions.
             * The values are on this device in pys_advanced_form_data, so the
             * browser puts them back just before each pixel initialises.
             * Normalisation mirrors the PHP side field for field -- if one
             * moves, both move.
             */
            AdvancedMatching: {

                normalizeEmail: function (value) {
                    if (typeof value !== 'string') {
                        return '';
                    }
                    var email = value.trim().toLowerCase();
                    if (email.length === 0 || email.length > 254) {
                        return '';
                    }
                    return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email) ? email : '';
                },

                normalizePhone: function (value) {
                    if (typeof value !== 'string') {
                        return '';
                    }
                    var digits = value.replace(/[^0-9]/g, '');
                    return digits.length > 0 ? digits : '';
                },

                normalizeName: function (value) {
                    if (typeof value !== 'string' || value.length > 1024) {
                        return '';
                    }
                    return value.trim().toLowerCase();
                },

                /**
                 * The identity this device carries, normalised and possibly
                 * all-empty. Never throws when the cookie is absent or corrupt.
                 */
                cookieIdentity: function () {
                    var data;
                    try {
                        data = Utils.getAdvancedFormData() || {};
                    } catch (e) {
                        data = {};
                    }
                    return {
                        email: this.normalizeEmail(data.email || ''),
                        phone: this.normalizePhone(data.phone || ''),
                        first_name: this.normalizeName(data.first_name || ''),
                        last_name: this.normalizeName(data.last_name || '')
                    };
                },

                /**
                 * @param {object} target      The pixel's advanced matching object, edited in place.
                 * @param {object} mapping     {targetKey: {field, hash}}
                 * @param {object} identity    Optional; defaults to cookieIdentity().
                 * @param {string} persistency Optional; defaults to options.data_persistency.
                 */
                merge: function (target, mapping, identity, persistency) {

                    if (!target || !mapping) {
                        return target;
                    }

                    identity = identity || this.cookieIdentity();

                    if (typeof persistency === 'undefined') {
                        persistency = typeof options !== 'undefined' ? options.data_persistency : '';
                    }

                    var keepData = persistency === 'keep_data';

                    Object.keys(mapping).forEach(function (targetKey) {

                        var rule = mapping[targetKey];
                        var value = identity[rule.field];

                        if (typeof value !== 'string' || value.length === 0) {
                            return;
                        }

                        var hasServerValue = typeof target[targetKey] === 'string'
                            && target[targetKey].length > 0;

                        if (hasServerValue && !keepData) {
                            return;
                        }

                        if (rule.hash) {
                            if (typeof sha256 !== 'function') {
                                return;
                            }
                            target[targetKey] = sha256(value);
                        } else {
                            target[targetKey] = value;
                        }
                    });

                    return target;
                }
            },

            getFormFilledData: function ( event ) {
                // First, resolve static/dynamic parameters
                if (event.params && Object.keys(event.params).length > 0) {
                    Object.entries(event.params).forEach(([key, value]) => {
                        // Resolve parameter value (static or dynamic)
                        const resolvedValue = resolveParamValue(value, key);
                        if (resolvedValue !== null) {
                            event.params[key] = resolvedValue;
                        }
                        else {
                            delete event.params[key];
                        }
                    });
                }
                return event;
            }
        };

    }(options);

    var Facebook = function (options) {


        var defaultEventTypes = [
            'PageView',
            'ViewContent',
            'Search',
            'AddToCart',
            'AddToWishlist',
            'InitiateCheckout',
            'AddPaymentInfo',
            'Purchase',
            'Lead',

            'Subscribe',
            'CustomizeProduct',
            'FindLocation',
            'StartTrial',
            'SubmitApplication',
            'Schedule',
            'Contact',
            'Donate'
        ];

        var initialized = false;
        /**
         * The `version.subdomainIndex.` prefix Meta's format calls for.
         * subdomainIndex is how many labels the cookie's domain has below
         * the public suffix (com=0, example.com=1, www.example.com=2), so it
         * must track cookieDomain()/probeCookieDomain() rather than a
         * hardcoded `fb.1.`. Only new values are affected — an existing
         * cookie is returned untouched.
         */
        var fbValuePrefix = function (){
            var resolved = cookieDomain();
            var scope = resolved ? String(resolved).replace(/^\./, '') : '';
            if (!scope) {
                try { scope = String(location.hostname || ''); } catch (e) { scope = ''; }
            }
            var dots = scope ? scope.split('.').length - 1 : 0;
            return 'fb.' + dots + '.' + Date.now() + '.';
        };
        // Meta's keep-or-replace rule for an _fbp the browser already holds,
        // as ParamBuilder 1.3.2 applies it: four dot-separated parts are kept
        // as they are, a fifth only if it is a valid appendix token. Nothing is
        // appended. PHP twins: pys_fb_valid_appendix() / pys_fbp_is_valid() in
        // includes/functions-fb-cookies.php.
        var pysFbValidAppendix = function (suffix) {
            suffix = String(suffix);
            var tokens = ['AQ', 'Ag', 'Aw', 'BA', 'BQ', 'Bg'];

            if (suffix.length === 2) {
                return tokens.indexOf(suffix) !== -1;
            }
            if (suffix.length !== 8 || !/^[A-Za-z0-9_-]+$/.test(suffix)) {
                return false;
            }

            var decoded;
            try {
                decoded = atob(suffix.replace(/-/g, '+').replace(/_/g, '/'));
            } catch (e) {
                return false;
            }

            return decoded.length === 6
                && decoded.charCodeAt(0) === 1
                && decoded.charCodeAt(1) >= 1
                && decoded.charCodeAt(1) <= tokens.length;
        };
        var pysFbpIsValid = function (v) {
            if (!v) return false;
            var p = String(v).split('.');
            if (p.length === 4) return true;
            if (p.length === 5) return pysFbValidAppendix(p[4]);
            return false;
        };
        var genereateFbp = function (){
            var existing = Cookies.get('_fbp');
            return pysFbpIsValid(existing) ? existing : fbValuePrefix()+Math.floor(Math.random() * 2147483648);
        };
        var genereateFbc = function (){
            return getUrlParameter('fbclid') ? fbValuePrefix()+getUrlParameter('fbclid') : ''
        };

        // The click id inside an _fbc value: segment 4 of
        // fb.<subdomain_index>.<creation_time>.<fbclid>[.<appendix>], indexed
        // from the front so an appendix is never taken for the click id.
        // PHP twin: pys_fbc_click_id() in includes/functions-fb-cookies.php.
        var fbcClickId = function (value) {
            var parts = String(value || '').split('.');

            return parts.length >= 4 && parts[0] === 'fb' ? parts[3] : '';
        };
        // fire server side event gdpr plugin installed
        var isApiDisabled = options.gdpr.all_disabled_by_api ||
            options.gdpr.facebook_disabled_by_api ||
            options.gdpr.cookiebot_integration_enabled ||
            options.gdpr.consent_magic_integration_enabled ||
            options.gdpr.cookie_notice_integration_enabled ||
            options.gdpr.cookie_law_info_integration_enabled;

        /**
         *
         * @param allData
         * @param params
         * @returns {string | null}
         */
        function sendFbServerEvent(allData,name,params) {
            let eventId = null;
            // sendEventId is true when the token-based Conversion API is on OR
            // when Meta-Enabled CAPI is on: in both cases Meta receives a second,
            // API-side copy of this event and dedupes it by eventID.
            // Only the token-based API needs an actual request from us, so the
            // hook/AJAX branches below stay gated on serverApiEnabled.
            if(options.facebook.sendEventId) {

                var isAtcFromHook = options.woo
                    && options.woo.addToCartCatchMethod === "add_cart_hook";

                if(options.facebook.serverApiEnabled && allData.e_id === "woo_remove_from_cart") {// server event will sended from hook
                    Facebook.updateEventId(allData.name);
                    allData.eventID = Facebook.getEventId(allData.name);
                } else if(options.facebook.serverApiEnabled && allData.e_id === "woo_add_to_cart_on_button_click" && isAtcFromHook) {
                    // Server event was already sent from the PHP hook
                    // (trackWooAddToCartEvent -> FacebookServer()->sendEventsNow).
                    // Keep the shared eventID PHP put on the event so the browser
                    // pixel dedupes against that server copy — do NOT re-send here,
                    // and do NOT regenerate the eventID.
                } else {
                    // send event from server if they was bloc by gdpr or need send with delay
                    allData.eventID = Utils.generateUniqueId(allData);

                    if(pysFbpIsValid(Cookies.get('_fbp'))){
                        params._fbp = Cookies.get('_fbp');
                    }
                    if(Cookies.get('_fbc')){
                        params._fbc = Cookies.get('_fbc');
                    }

                    if( options.facebook.serverApiEnabled && ( options.ajaxForServerEvent || isApiDisabled ) ){
                        var json = {
                            action: 'pys_api_event',
                            pixel: 'facebook',
                            event: name,
                            event_slug: allData.e_id,
                            data:params,
                            ids:options.facebook.pixelIds,
                            eventID:allData.eventID,
                            url:window.location.href,
                            ajax_event:options.ajax_event
                        };
                        if(allData.hasOwnProperty('woo_order')) {
                            json['woo_order'] = allData.woo_order;
                        }
                        if(allData.hasOwnProperty('edd_order')) {
                            json['edd_order'] = allData.edd_order;
                        }
                        if(allData.hasOwnProperty('order_key') && allData.order_key) {
                            json['order_key'] = allData.order_key;
                        }
                        if (pageReferrer) {
                            json.referrer_url = pageReferrer;
                        }

                        // One copy per event, whatever flags it carries.
                        if ( Utils.isLinkEvent( allData ) || allData.type != 'static' ) {
                            Utils.sendServerEventAfter( json, 0 );
                        } else if ( options.ajaxForServerStaticEvent || ( allData.hasOwnProperty( 'ajaxFire' ) && allData.ajaxFire ) ) {
                            Utils.sendServerEventAfter( json, 0 );
                        }
                    }
                }
                delete params._fbp;
                delete params._fbc;
                eventId = allData.eventID
            }
            return eventId;
        }

        /**
         * Meta "Sensitive Data": remove the selected parameters. A damaged
         * selection (not an array) removes nothing, and the parameters Meta
         * needs for the event and for catalog matching are never removed.
         * Same rules as SensitiveData::filterParams() in PHP.
         */
        function filterSensitiveParams(params) {
            if (options.facebook.enabled_medical && Array.isArray(options.facebook.do_not_track_medical_param)) {
                var protectedParams = ['value', 'currency', 'num_items', 'content_ids', 'content_type', 'contents'];
                options.facebook.do_not_track_medical_param.forEach(function (key) {
                    if (key && protectedParams.indexOf(key) === -1) {
                        delete params[key];
                    }
                });
            }
            return params;
        }

        // disable() stops what PixelYourSite sends. Meta's own script would go
        // on by itself (automatic events, the _fbp refresh), so a withdrawal on
        // a page where the pixel already runs is passed on to it, and taken
        // back when the visitor agrees again. A refusal before the pixel was
        // loaded here is not: that fbq, if there is one, is not ours.
        var consentRevoked = false;
        function revokePixelConsent() {
            if (initialized && typeof window.fbq === 'function') {
                window.fbq('consent', 'revoke');
                consentRevoked = true;
            }
        }
        function grantPixelConsent() {
            if (consentRevoked && typeof window.fbq === 'function') {
                window.fbq('consent', 'grant');
            }
            consentRevoked = false;
        }

        function fireEvent(name, allData) {

            if(typeof window.pys_disable_event_filter === "function" && window.pys_disable_event_filter(name,'facebook')) {
                return;
            }

            var actionType = defaultEventTypes.includes(name) ? 'track' : 'trackCustom';
            var data = allData.params;
            var params = {};
            var arg = {};
            Utils.copyProperties(data, params);
            params = filterSensitiveParams(params);
            let eventId = sendFbServerEvent(allData,name,params)


            if("hCR" === name) {
                return;
            }

            if (options.debug) {
                console.log('[Facebook] ' + name, params,"eventID",eventId);
            }

            if(eventId != null) {
                arg.eventID = eventId;
            }

            fbq(actionType, name, params, arg);

        }

        /**
         * Public API
         */
        return {
            tag: function() {
                return "facebook";
            },
            isEnabled: function () {
                return options.hasOwnProperty('facebook') && !Utils.isSensitiveSearchPage(options.facebook.sensitive_search, window.location);
            },

            disable: function () {
                revokePixelConsent();
                initialized = false;
            },
            advancedMatching: function () {
                if(options.facebook.advancedMatchingEnabled) {
                    let advancedMatching = {};
                    if(Object.keys(options.facebook.advancedMatching).length > 0) {
                        advancedMatching = options.facebook.advancedMatching;
                    }

                    Utils.AdvancedMatching.merge(advancedMatching, {
                        em: { field: 'email',      hash: false },
                        ph: { field: 'phone',      hash: false },
                        fn: { field: 'first_name', hash: false },
                        ln: { field: 'last_name',  hash: false }
                    });

                    if(!Utils.externalIdConsentGiven()){
                        // also drops a value the page printed in
                        delete advancedMatching.external_id;
                    }
                    else if(!advancedMatching.hasOwnProperty("external_id")){
                        if (Cookies.get('pbid') || (options.hasOwnProperty('pbid') && options.pbid)) {
                            advancedMatching["external_id"] = Cookies.get('pbid') ? Cookies.get('pbid') : options.pbid;
                        }
                    }
                    else if(advancedMatching.external_id != Cookies.get('pbid'))
                    {
                        advancedMatching["external_id"] = Cookies.get('pbid') ? Cookies.get('pbid') : advancedMatching.external_id;
                    }
                    if(Object.keys(advancedMatching).length > 0) {
                        return advancedMatching;
                    }
                }
                return false
            },
            /**
             * Load pixel's JS
             */
            loadPixel: function () {

                if (initialized || !this.isEnabled() || !Utils.consentGiven('facebook')) {
                    return;
                }

                // First visit: wait (briefly) for this browser's external_id, so
                // the very first PageView is not sent under the inline value.
                if (Utils.holdForIdentity(function () { Facebook.loadPixel(); })) {
                    return;
                }

                !function (f, b, e, v, n, t, s) {
                    if (f.fbq) return;
                    n = f.fbq = function () {
                        n.callMethod ?
                            n.callMethod.apply(n, arguments) : n.queue.push(arguments)
                    };
                    if (!f._fbq) f._fbq = n;
                    n.push = n;
                    n.loaded = !0;
                    n.version = '2.0';
                    n.agent = 'dvpixelyoursite';
                    n.queue = [];
                    t = b.createElement(e);
                    t.async = !0;
                    t.src = v;
                    s = b.getElementsByTagName(e)[0];
                    s.parentNode.insertBefore(t, s)
                }(window,
                    document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');

                // Consent is back after a withdrawal on this page.
                grantPixelConsent();

                // Report the cookie domain here too, not just from
                // manageCookies(): this runs under the `facebook` pixel's own
                // consent, which can differ from and outlast the `pys`
                // script's consent (e.g. under ConsentMagic's separate
                // category assignments), so PHP might otherwise never learn
                // the scope for a visitor who only accepted this pixel.
                //
                // `pys_cd` only ever appears here alongside a cookie we are
                // already writing at that scope, so it can never be the first
                // cookie a visitor receives. disabled_all_cookie is still
                // honoured, matching the call in manageCookies().
                if (!options.cookie || !options.cookie.disabled_all_cookie) {
                    reportCookieDomain(cookieDomain());
                }

                // Meta's cookies keep their own lifetime: cookie_duration is the
                // "First Visit" attribution window and defaults to 7 days, which
                // would mint a new browser identity every week. PHP twin:
                // pys_fb_cookie_lifetime(). The fallback covers a page cached
                // before the option existed.
                let expires = parseInt(options.fb_cookie_duration) || 90;
                if(!pysFbpIsValid(Cookies.get('_fbp'))) {
                    Cookies.set('_fbp',genereateFbp(),  { expires: expires,path: '/',domain: cookieDomain() });
                }

                // A new click replaces the stored value, so a returning visitor
                // is reported under the ad they just clicked. The same click id
                // does not: rewriting would move creation_time and tell Meta the
                // click just happened. PHP twin: pys_fbc_needs_refresh().
                var urlFbclid = getUrlParameter('fbclid');

                if (urlFbclid && fbcClickId(Cookies.get('_fbc')) !== urlFbclid) {
                    Cookies.set('_fbc',genereateFbc(),  { expires: expires,path: '/',domain: cookieDomain() });
                }

                // Now that Facebook consent is confirmed, mirror the session
                // entry referrer (if any) into the session cookie so PHP can
                // use it as a fallback for orphan server-only events.
                getOrInitSessionEntryReferrer(true);

                // Refresh the per-page event referrer cookie so checkout
                // hooks can snapshot the buyer's prior page.
                writeEventReferrerCookie();

                // initialize pixel
                options.facebook.pixelIds.forEach(function (pixelId) {
                    if (options.facebook.removeMetadata) {
                        fbq('set', 'autoConfig', false, pixelId);
                    }
                    let advancedMatching = Facebook.advancedMatching();

                    let lduMode = +options.facebook.meta_ldu === 1;

                    // On a cached page only CS_Data is refreshed for the current visitor
                    if ( options.gdpr.consent_magic_integration_enabled && typeof CS_Data !== 'undefined'
                        && typeof CS_Data.cs_meta_ldu_mode !== 'undefined' ) {
                        lduMode = Utils.csModeEnabled( CS_Data.cs_meta_ldu_mode );
                    }

                    if ( lduMode ) {
                        fbq( 'dataProcessingOptions', [ 'LDU' ], 0, 0 );
                    }

                    // Meta-Enabled Conversion API: let Meta build its own API
                    // events out of this pixel's data. Must run right before init.
                    if (Utils.isMetaEnabledCapiPixel(pixelId)) {
                        fbq('optinMetaEnabledCapi', pixelId);
                    }

                    if (options.gdpr.consent_magic_integration_enabled && typeof CS_Data !== "undefined") {
                        if(!advancedMatching) {
                            fbq('init', pixelId);
                        } else {
                            var test_prefix = CS_Data.test_prefix;
                            var cs_advanced_matching = Cookies.get('cs_enabled_advanced_matching'+test_prefix);
                            if (jQuery('#cs_enabled_advanced_matching'+test_prefix).length > 0) {
                                if (cs_advanced_matching == 'yes') {
                                    fbq('init', pixelId, advancedMatching);
                                } else {
                                    fbq('init', pixelId);
                                }
                            } else {
                                fbq('init', pixelId, advancedMatching);
                            }
                        }
                    } else {
                        if(!advancedMatching) {
                            fbq('init', pixelId);
                        }  else {
                            fbq('init', pixelId, advancedMatching);
                        }
                    }
                });

                initialized = true;

                Utils.fireStaticEvents('facebook');

            },

            fireEvent: function (name, data) {

                if (!initialized || !this.isEnabled()) {
                    return false;
                }

                data.delay = data.delay || 0;
                data.params = data.params || {};

                if (data.delay === 0) {

                    fireEvent(name, data);

                } else {

                    setTimeout(function (name, params) {
                        fireEvent(name, params);
                    }, data.delay * 1000, name, data);

                }

                return true;

            },

            onCommentEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onDownloadEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onFormEvent: function (event) {

                this.fireEvent(event.name, event);

            },

            onWooAddToCartOnButtonEvent: function (product_id) {

                if(!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()];
                window.pysWooProductData = window.pysWooProductData || {};
                if (window.pysWooProductData.hasOwnProperty(product_id)) {
                    if (window.pysWooProductData[product_id].hasOwnProperty('facebook')) {
                        event = Utils.copyProperties(event, {})
                        Utils.copyProperties(window.pysWooProductData[product_id]['facebook'].params, event.params)
                        this.fireEvent(event.name, event);
                    }
                }
            },

            onWooAddToCartOnSingleEvent: function (product_id, qty, product_type, $form) {

                window.pysWooProductData = window.pysWooProductData || {};
                if(!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                if (product_type === Utils.PRODUCT_VARIABLE && !options.facebook.wooVariableAsSimple) {
                    product_id = parseInt($form.find('input[name="variation_id"]').val());
                }

                if (window.pysWooProductData.hasOwnProperty(product_id)) {
                    if (window.pysWooProductData[product_id].hasOwnProperty('facebook')) {


                        Utils.copyProperties(window.pysWooProductData[product_id]['facebook'].params, event.params);

                        var groupValue = 0;
                        if(product_type === Utils.PRODUCT_GROUPED ) {
                            $form.find(".woocommerce-grouped-product-list .qty").each(function(index){
                                var childId = $(this).attr('name').replaceAll("quantity[","").replaceAll("]","");
                                var quantity = parseInt($(this).val());
                                if(isNaN(quantity)) {
                                    quantity = 0;
                                }
                                var childItem = window.pysWooProductData[product_id]['facebook'].grouped[childId];

                                if(quantity == 0) {
                                    event.params.content_ids.forEach(function(el,index,array) {
                                        if(el == childItem.content_id) {
                                            array.splice(index, 1);
                                        }
                                    });
                                }

                                if(event.params.hasOwnProperty('contents')) {
                                    event.params.contents.forEach(function(el,index,array) {
                                        if(el.id == childItem.content_id) {
                                            if(quantity > 0){
                                                el.quantity = quantity;
                                            } else {
                                                array.splice(index, 1);
                                            }
                                        }
                                    });
                                }


                                groupValue += childItem.price * quantity;
                            });
                            if(groupValue == 0) return; // skip if no items selected
                        }

                        // maybe customize value option
                        if (options.woo.addToCartOnButtonValueEnabled && options.woo.addToCartOnButtonValueOption !== 'global') {

                            if(product_type === Utils.PRODUCT_GROUPED) {
                                event.params.value = groupValue;
                            } else if(product_type === Utils.PRODUCT_BUNDLE) {
                                var data = $(".bundle_form .bundle_data").data("bundle_form_data");
                                var items_sum = getBundlePriceOnSingleProduct(data);
                                event.params.value = (parseInt(data.base_price) + items_sum )* qty;
                            } else {
                                event.params.value = event.params.value * qty;
                            }
                        }

                        // only when non Facebook for WooCommerce logic used
                        if (event.params.hasOwnProperty('contents') && product_type !== Utils.PRODUCT_GROUPED) {
                            event.params.contents[0].quantity = qty;
                        }

                        this.fireEvent(event.name, event);

                    }
                }
            },

            onWooRemoveFromCartEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onEddAddToCartOnButtonEvent: function (download_id, price_index, qty) {

                if(!options.dynamicEvents.edd_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.edd_add_to_cart_on_button_click[this.tag()]);

                if (window.pysEddProductData && window.pysEddProductData.hasOwnProperty(download_id)) {

                    var index;

                    if (price_index) {
                        index = download_id + '_' + price_index;
                    } else {
                        index = download_id;
                    }

                    if (window.pysEddProductData[download_id].hasOwnProperty(index)) {
                        if (window.pysEddProductData[download_id][index].hasOwnProperty('facebook')) {


                            Utils.copyProperties(window.pysEddProductData[download_id][index]['facebook']["params"], event.params)

                            // maybe customize value option
                            if (options.edd.addToCartOnButtonValueEnabled && options.edd.addToCartOnButtonValueOption !== 'global') {
                                event.params.value = event.params.value * qty;
                            }

                            // update contents qty param
                            var contents = event.params.contents;
                            contents[0].quantity = qty;
                            event.params.contents = contents;

                            this.fireEvent(event.name,event);

                        }
                    }

                }

            },

            onEddRemoveFromCartEvent: function (event) {
                this.fireEvent(event.name, event);
            },
            onPageScroll: function (event) {
                this.fireEvent(event.name, event);
            },
            onTime: function (event) {
                this.fireEvent(event.name, event);
            },
            initEventIdCookies: function (key) {
                var ids = {};
                ids[key] = pys_generate_token(36)
                Cookies.set('pys_fb_event_id', JSON.stringify(ids));
            },
            updateEventId:function(key) {
                var cooData = Cookies.get("pys_fb_event_id")
                if(cooData === undefined) {
                    this.initEventIdCookies(key);
                } else {
                    var data = JSON.parse(cooData);
                    data[key] = pys_generate_token(36);
                    Cookies.set('pys_fb_event_id', JSON.stringify(data) );
                }
            },

            getEventId:function (key) {
                var data = Cookies.get("pys_fb_event_id");
                if(data === undefined) {
                    this.initEventIdCookies(key);
                    data = Cookies.get("pys_fb_event_id");
                }
                return JSON.parse(data)[key];
            },

            sendFacebookRestAPIRequest: function(allData, name, params) {
                if (typeof window.pysFacebookRest === 'undefined' || !window.pysFacebookRest.restApiUrl) {
                    return;
                }

                const restApiData = {
                    event: name,
                    data: JSON.stringify(params),
                    ids: allData.pixelIds || options.facebook.pixelIds,
                    eventID: allData.eventID,
                    woo_order: allData.woo_order || 0,
                    edd_order: allData.edd_order || 0,
                    order_key: allData.order_key || ''
                };

                if (pageReferrer) {
                    restApiData.referrer_url = pageReferrer;
                }

                // Variant A: send the actual page URL where the event happened
                // so the server sets event_source_url to this page, not the
                // REST endpoint. PHP applies enable_remove_source_url_params.
                restApiData.event_source_url = window.location.href;

                // Try sendBeacon first
                if (navigator.sendBeacon) {
                    const formData = new FormData();
                    Object.keys(restApiData).forEach(key => {
                        if (Array.isArray(restApiData[key])) {
                            restApiData[key].forEach(value => {
                                formData.append(key + '[]', value);
                            });
                        } else {
                            formData.append(key, restApiData[key]);
                        }
                    });

                    if (navigator.sendBeacon(window.pysFacebookRest.restApiUrl, formData)) {
                        return;
                    }
                }

                // Fallback to fetch
                fetch(window.pysFacebookRest.restApiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: new URLSearchParams(restApiData)
                }).catch(() => {
                    // Fallback to AJAX if fetch fails
                    this.sendAjaxFallback(allData, name, params);
                });
            },

            sendAjaxFallback: function(allData, name, params) {
                var json = {
                    action: 'pys_api_event',
                    pixel: 'facebook',
                    event: name,
                    data: params,
                    ids: allData.pixelIds || options.facebook.pixelIds,
                    eventID: allData.eventID,
                    url: window.location.href,
                    ajax_event: options.ajax_event
                };
                if (allData.hasOwnProperty('woo_order')) {
                    json['woo_order'] = allData.woo_order;
                }
                if (allData.hasOwnProperty('edd_order')) {
                    json['edd_order'] = allData.edd_order;
                }
                if (allData.hasOwnProperty('order_key') && allData.order_key) {
                    json['order_key'] = allData.order_key;
                }
                if (pageReferrer) {
                    json.referrer_url = pageReferrer;
                }

                Utils.sendServerAjaxRequest(options.ajaxUrl, json);
            },
        };

    }(options);

    var Analytics = function (options) {

        var initialized = false;

        /**
         * Fires event
         *
         * @link: https://developers.google.com/analytics/devguides/collection/gtagjs/sending-data
         * @link: https://developers.google.com/analytics/devguides/collection/gtagjs/events
         * @link: https://developers.google.com/gtagjs/reference/event
         * @link: https://developers.google.com/gtagjs/reference/parameter
         *
         * @link: https://developers.google.com/analytics/devguides/collection/gtagjs/custom-dims-mets
         *
         * @param name
         * @param data
         */
        function fireEvent(name, data) {

            if(typeof window.pys_disable_event_filter === "function" && window.pys_disable_event_filter(name,'ga')) {
                return;
            }

            var eventParams = Utils.copyProperties(data, {});
            var _fireEvent = function (tracking_id,name,params) {

                // Firing without a destination would park the hit inside gtag.js
                // instead of sending it, which Tag Assistant reports as a missing
                // config command. Skip, but keep the reason visible in debug mode.
                if (!Utils.hasSendToTarget(tracking_id)) {
                    if (options.debug) {
                        console.warn('[Google Analytics] ' + name + ' skipped: empty tracking ID', {
                            trackingIds: options.ga.trackingIds
                        });
                    }
                    return;
                }

                params['send_to'] = tracking_id;

                if (options.debug) {
                    console.log('[Google Analytics #' + tracking_id + '] ' + name, params);
                }

                Utils.gtagPush('event', name, params);

            };
            options.ga.trackingIds.forEach(function (tracking_id) {
                var copyParams = Utils.copyProperties(eventParams, {}); // copy params because mapParamsTov4 can modify it
                var params = mapParamsTov4(tracking_id,name,copyParams)
                _fireEvent(tracking_id,name,params);
            });

        }
        function mapParamsTov4(tag,name,param) {
            //GA4 automatically collects a number of parameters for all events
            delete param.landing_page;
            // end
            if(isv4(tag)) {
                delete param.traffic_source;
                delete param.event_category;
                delete param.event_label;
                delete param.ecomm_prodid;
                delete param.ecomm_pagetype;
                delete param.ecomm_totalvalue;
                if(name === 'search') {
                    param['search'] = param.search_term;
                    delete param.search_term;
                    delete param.dynx_itemid;
                    delete param.dynx_pagetype;
                    delete param.dynx_totalvalue;
                }
            }
            return param;
        }

        function isv4(tag) {
            return tag.indexOf('G') === 0;
        }

        /**
         * Public API
         */
        return {
            tag: function() {
                return "ga";
            },
            isEnabled: function () {
                return options.hasOwnProperty('ga');
            },

            disable: function () {
                initialized = false;
            },

            loadPixel: function () {

                if (initialized || !this.isEnabled() || !Utils.consentGiven('analytics')) {
                    return;
                }

                Utils.loadGoogleTag(options.ga.trackingIds[0]);
                var config = {};
                // Cross-Domain tracking
                if (options.ga.crossDomainEnabled) {
                    config.linker = {
                        accept_incoming: options.ga.crossDomainAcceptIncoming,
                        domains: options.ga.crossDomainDomains
                    };
                }
                var ids = options.ga.trackingIds;
                // configure tracking ids
                ids.forEach(function (trackingId,index) {
                    var obj = options.ga.isDebugEnabled;
                    var searchValue = "index_"+index;
                    var config_for_tag = Object.assign({}, options.config);
                    config_for_tag.debug_mode = false;
                    config_for_tag.send_page_view = !options.ga.custom_page_view_event;
                    for (var key in obj) {
                        if (obj.hasOwnProperty(key) && obj[key] === searchValue) {
                            config_for_tag.debug_mode = true;
                            break;
                        }
                    }
                    if(!config_for_tag.debug_mode)
                    {
                        delete config_for_tag.debug_mode;
                    }
                    if(isv4(trackingId)) {
                        if(options.ga.disableAdvertisingFeatures) {
                            config_for_tag.allow_google_signals = false
                        }
                        if(options.ga.disableAdvertisingPersonalization) {
                            config_for_tag.allow_ad_personalization_signals = false
                        }
                    }
                    if(options.ga.hasOwnProperty('additionalConfig')){
                        if(options.ga.additionalConfig.hasOwnProperty(trackingId) && options.ga.additionalConfig[trackingId]){
                            config_for_tag.first_party_collection = options.ga.additionalConfig[trackingId].first_party_collection;
                        }

                    }
                    if(options.ga.hasOwnProperty('serverContainerUrls')){
                        if(options.ga.serverContainerUrls.hasOwnProperty(trackingId) && options.ga.serverContainerUrls[trackingId].enable_server_container != false){
                            if(options.ga.serverContainerUrls[trackingId].server_container_url != ''){
                                config_for_tag.server_container_url = options.ga.serverContainerUrls[trackingId].server_container_url;
                            }
                            if(options.ga.serverContainerUrls[trackingId].transport_url != ''){
                                config_for_tag.transport_url = options.ga.serverContainerUrls[trackingId].transport_url;
                            }
                        }
                    }
                    if (options.gdpr.cookiebot_integration_enabled && typeof Cookiebot !== 'undefined') {

                        var cookiebot_consent_category = options.gdpr['cookiebot_analytics_consent_category'];
                        if (options.gdpr['analytics_prior_consent_enabled']) {
                            if (Cookiebot.consented === true && Cookiebot.consent[cookiebot_consent_category]) {
                                Utils.gtagPush('config', trackingId, config_for_tag);
                            }
                        } else {
                            if (Cookiebot.consent[cookiebot_consent_category]) {
                                Utils.gtagPush('config', trackingId, config_for_tag);
                            }
                        }
                    }
                    else
                    {
                        Utils.gtagPush('config', trackingId, config_for_tag);
                    }
                });

                initialized = true;

                Utils.fireStaticEvents('ga');

            },

            fireEvent: function (name, data) {

                if (!initialized || !this.isEnabled()) {
                    return false;
                }

                data.delay = data.delay || 0;
                data.params = data.params || {};
                data.params.eventID = Utils.generateUniqueId(data);
                if (data.delay === 0) {

                    fireEvent(name, data.params);

                } else {

                    setTimeout(function (name, params) {
                        fireEvent(name, params);
                    }, data.delay * 1000, name, data.params);

                }

                return true;

            },

            onCommentEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onDownloadEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onFormEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onWooAddToCartOnButtonEvent: function (product_id) {

                if(!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                if (window.pysWooProductData.hasOwnProperty(product_id)) {
                    if (window.pysWooProductData[product_id].hasOwnProperty('ga')) {
                        Utils.copyProperties(window.pysWooProductData[product_id]['ga'].params, event.params)
                        this.fireEvent(event.name, event);
                    }
                }


            },

            onWooAddToCartOnSingleEvent: function (product_id, qty, product_type, $form) {

                window.pysWooProductData = window.pysWooProductData || {};

                if(!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                if (product_type === Utils.PRODUCT_VARIABLE && !options.ga.wooVariableAsSimple) {
                    product_id = parseInt($form.find('input[name="variation_id"]').val());
                }

                if (window.pysWooProductData.hasOwnProperty(product_id)) {
                    if (window.pysWooProductData[product_id].hasOwnProperty('ga')) {

                        Utils.copyProperties(window.pysWooProductData[product_id]['ga'].params, event.params);
                        if(product_type === Utils.PRODUCT_GROUPED ) {
                            var groupValue = 0;
                            $form.find(".woocommerce-grouped-product-list .qty").each(function(index){
                                var childId = $(this).attr('name').replaceAll("quantity[","").replaceAll("]","");
                                var quantity = parseInt($(this).val());
                                if(isNaN(quantity)) {
                                    quantity = 0;
                                }
                                var childItem = window.pysWooProductData[product_id]['ga'].grouped[childId];
                                // update quantity
                                event.params.items.forEach(function(el,index,array) {
                                    if(el.id == childItem.content_id) {
                                        if(quantity > 0){
                                            el.quantity = quantity;
                                        } else {
                                            array.splice(index, 1);
                                        }
                                    }
                                });
                                groupValue += childItem.price * quantity;
                            });
                            if(options.woo.addToCartOnButtonValueEnabled &&
                                options.woo.addToCartOnButtonValueOption !== 'global' &&
                                event.params.hasOwnProperty('ecomm_totalvalue')) {
                                event.params.ecomm_totalvalue = groupValue;
                            }

                            if(groupValue == 0) return; // skip if no items selected
                        } else {
                            // update items qty param
                            event.params.items[0].quantity = qty;
                        }

                        // maybe customize value option
                        if (options.woo.addToCartOnButtonValueEnabled &&
                            options.woo.addToCartOnButtonValueOption !== 'global' &&
                            product_type !== Utils.PRODUCT_GROUPED)
                        {
                            if(event.params.hasOwnProperty('ecomm_totalvalue')) {
                                event.params.ecomm_totalvalue = event.params.items[0].price * qty;
                            }

                        }


                        this.fireEvent(event.name, event);
                    }
                }

            },

            onWooRemoveFromCartEvent: function (event) {

                this.fireEvent(event.name, event);

            },

            onEddAddToCartOnButtonEvent: function (download_id, price_index, qty) {

                if(!options.dynamicEvents.edd_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.edd_add_to_cart_on_button_click[this.tag()]);


                if (window.pysEddProductData && window.pysEddProductData.hasOwnProperty(download_id)) {

                    var index;

                    if (price_index) {
                        index = download_id + '_' + price_index;
                    } else {
                        index = download_id;
                    }

                    if (window.pysEddProductData[download_id].hasOwnProperty(index)) {
                        if (window.pysEddProductData[download_id][index].hasOwnProperty('ga')) {

                            Utils.copyProperties(window.pysEddProductData[download_id][index]['ga'].params, event.params);

                            // update items qty param
                            event.params.items[0].quantity = qty;

                            this.fireEvent(event.name,event);

                        }
                    }

                }

            },

            onEddRemoveFromCartEvent: function (event) {
                this.fireEvent(event.name, event);
            },
            onPageScroll: function (event) {
                this.fireEvent(event.name, event);
            },
            onTime: function (event) {
                this.fireEvent(event.name, event);
            },

        };

    }(options);

    var GTM = function (options) {
        var initialized = false;

        var datalayer_name = 'dataLayer';
        /*
         * @param name
         * @param data
         */
        function fireEvent(name, event) {
            if(typeof window.pys_disable_event_filter === "function" && window.pys_disable_event_filter(name,'gtm')) {
                return;
            }


            var eventParams = event.params;
            var data = event.params;
            var valuesArray = Object.values(event.trackingIds);
            var ids = valuesArray;
            Utils.copyProperties(Utils.getRequestParams(), eventParams);
            var _fireEvent = function (tracking_id,name,params, event=null) {
                var eventData = {};
                var ContainerCodeHasTag = !options.gtm.gtm_just_data_layer && tracking_id.length > 0;
                if(ContainerCodeHasTag) {
                    params['send_to'] = tracking_id;
                }
                else if(!options.gtm.gtm_just_data_layer){
                    return
                }

                if (params.hasOwnProperty('ecommerce')) {
                    eventData.ecommerce = params.ecommerce;
                    delete params.ecommerce;
                }

                var automatedParams = { ...params };
                [params['manualName'], 'manualName', 'triggerType'].forEach(key => delete automatedParams[key]);
                if(event && (!event.hasOwnProperty('hasAutoParam') || (event.hasOwnProperty('hasAutoParam') && event.hasAutoParam))) {
                    eventData.automatedParameters = automatedParams;
                }

// Move custom parameters to eventData

                if (params.hasOwnProperty(params['manualName'])) {
                    eventData[params['manualName']] = params[params['manualName']];
                    delete params[params['manualName']];
                }

                ['manualName','triggerType'].forEach(key => {
                    if (params.hasOwnProperty(key)) {
                        eventData[key] = params[key];
                        delete params[key];
                    }
                });

                eventData.manualDataLayer = Utils.resolveGtmDataLayerName();

                eventData.event = name;

                if (options.debug) {
                    if (ContainerCodeHasTag){
                        console.log('[Google GTM #' + tracking_id + '] ' + name, eventData);
                    }
                    else {
                        console.log('[Google GTM push to "'+datalayer_name+'"] ' + name, eventData);
                    }
                }
                window[datalayer_name].push(eventData);

            };

            var copyParams = Utils.copyProperties(eventParams, {}); // copy params because mapParamsToGTM can modify it

            var params = mapParamsToGTM(ids,name,copyParams)

            params.event_id = Utils.generateUniqueId(event);

            _fireEvent(ids, name, params, event);
        }

        function normalizeEventName(eventName) {

            var matches = {
                ViewContent: 'view_item',
                AddToCart: 'add_to_cart',
                AddToWishList: 'add_to_wishlist',
                InitiateCheckout: 'begin_checkout',
                Purchase: 'purchase',
                Lead: 'generate_lead',
                CompleteRegistration: 'sign_up',
                AddPaymentInfo: 'set_checkout_option'
            };

            return matches.hasOwnProperty(eventName) ? matches[eventName] : eventName;

        }

        function mapParamsToGTM(tag,name,param) {
            //GA4 automatically collects a number of parameters for all events
            var hasGTM = false;

            // end
            if (Array.isArray(tag)) {
                hasGTM = tag.some(function (element) {
                    return isGTM(element);
                });
            } else if(isGTM(tag)) {
                // tag is a string and matches GTM
                hasGTM = true;
            }
            if(hasGTM) {
                delete param.event_category;
                delete param.event_label;

                delete param.analytics_storage;
                delete param.ad_storage;
                delete param.ad_user_data;
                delete param.ad_personalization;

                if(name === 'search') {
                    param['search'] = param.search_term;
                    delete param.search_term;
                    delete param.dynx_itemid;
                    delete param.dynx_pagetype;
                    delete param.dynx_totalvalue;
                }
            }
            return param;
        }

        function isGTM(tag) {
            return tag.indexOf('GTM') === 0;
        }
        /**
         * Public API
         */
        return {
            tag: function() {
                return "gtm";
            },
            isEnabled: function () {
                return options.hasOwnProperty('gtm');
            },
            disable: function () {
                initialized = false;
            },
            updateEnhancedConversionData : function () {
                if (!initialized || !this.isEnabled()) {
                    return;
                }
                if(options.hasOwnProperty("tracking_analytics") && options.tracking_analytics.hasOwnProperty("userDataEnable") && options.tracking_analytics.userDataEnable) {
                    var advanced = Utils.getAdvancedFormData();
                    if (Object.keys(advanced).length > 0) {
                        window[datalayer_name].push({'user_data' : advanced});
                    }
                }
            },
            loadPixel: function () {

                if (initialized || !this.isEnabled() || !Utils.consentGiven('gtm')) {
                    return;
                }
                datalayer_name = Utils.resolveGtmDataLayerName();

                for (var i = 0; i < options.gtm.trackingIds.length; i++) {
                    var trackingId = options.gtm.trackingIds[i];
                    if (!options.gtm.gtm_just_data_layer) {
                        console.log('[PYS] Google Tag Manager container code loaded');
                        Utils.loadGTMScript(trackingId);
                        break;
                    }
                }
                if(options.gtm.gtm_just_data_layer) {
                    console.warn && console.warn("[PYS] Google Tag Manager container code placement set to OFF !!!");
                    console.warn && console.warn("[PYS] Data layer codes are active but GTM container must be loaded using custom coding !!!");
                    // Send the consent state even when GTM script loading is handled
                    // externally: gtm_just_data_layer with tracking IDs configured skips
                    // loadGTMScript() entirely. When trackingIds is empty, loadGTMScript()
                    // below runs too and would reach this again — pushGTMConsentState()
                    // is idempotent per page load, so the container still sees one command.
                    Utils.pushGTMConsentState( datalayer_name );
                    if(options.gtm.trackingIds.length == 0){
                        Utils.loadGTMScript();
                    }
                }

                if(options.hasOwnProperty("tracking_analytics") && options.tracking_analytics.hasOwnProperty("userDataEnable") && options.tracking_analytics.userDataEnable){
                    var advanced = Utils.getAdvancedFormData();
                    if(Object.keys(advanced).length > 0){
                        window[datalayer_name].push({'user_data' : advanced});
                    }
                }


                var config = {};

                if(options.user_id && options.user_id != 0) {
                    config.user_id = options.user_id;
                }

                // Cross-Domain tracking

                var ids = options.gtm.trackingIds;


                initialized = true;

                Utils.fireStaticEvents('gtm');
            },

            fireEvent: function (name, data) {

                if (!initialized || !this.isEnabled()) {
                    return false;
                }

                data.delay = data.delay || 0;
                data.params = data.params || {};

                if (data.delay === 0) {

                    fireEvent(name, data);

                } else {

                    setTimeout(function (name, params) {
                        fireEvent(name, params);
                    }, data.delay * 1000, name, data);

                }

                return true;

            },

            onCommentEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onDownloadEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onFormEvent: function (event) {
                this.fireEvent(event.name, event);
            },

            onWooAddToCartOnButtonEvent: function (product_id, prod_info = null) {
                if(!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                if (window.pysWooProductData.hasOwnProperty(product_id)) {
                    if (window.pysWooProductData[product_id].hasOwnProperty('gtm')) {
                        Utils.copyProperties(window.pysWooProductData[product_id]['gtm'].params, event.params)
                        this.fireEvent(event.name, event);
                    }
                }

            },

            onWooAddToCartOnSingleEvent: function (product_id, qty, product_type, $form) {
                window.pysWooProductData = window.pysWooProductData || {};

                if(!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                if (product_type === Utils.PRODUCT_VARIABLE && !options.gtm.wooVariableAsSimple) {
                    product_id = parseInt($form.find('input[name="variation_id"]').val());
                }

                if (window.pysWooProductData.hasOwnProperty(product_id)) {
                    if (window.pysWooProductData[product_id].hasOwnProperty('gtm')) {

                        Utils.copyProperties(window.pysWooProductData[product_id]['gtm'].params, event.params);

                        params = event.params.hasOwnProperty('ecommerce') ? event.params.ecommerce : event.params;

                        if(product_type === Utils.PRODUCT_GROUPED ) {
                            var groupValue = 0;
                            $form.find(".woocommerce-grouped-product-list .qty").each(function(index){
                                var childId = $(this).attr('name').replaceAll("quantity[","").replaceAll("]","");
                                var quantity = parseInt($(this).val());
                                if(isNaN(quantity)) {
                                    quantity = 0;
                                }
                                var childItem = window.pysWooProductData[product_id]['gtm'].grouped[childId];
                                params.items.forEach(function(el,index,array) {
                                    if(el.id == childItem.content_id) {
                                        if(quantity > 0){
                                            el.quantity = quantity;
                                            el.price = childItem.price;
                                        } else {
                                            array.splice(index, 1);
                                        }
                                    }
                                });
                                groupValue += childItem.price * quantity;
                            });

                            if(options.woo.addToCartOnButtonValueEnabled &&
                                options.woo.addToCartOnButtonValueOption !== 'global' &&
                                params.hasOwnProperty('value')) {
                                params.value = groupValue;
                            }

                            if(groupValue == 0) return; // skip if no items selected
                        } else {
                            // update items qty param
                            params.items[0].quantity = qty;
                        }

                        // maybe customize value option
                        if (options.woo.addToCartOnButtonValueEnabled &&
                            options.woo.addToCartOnButtonValueOption !== 'global' &&
                            product_type !== Utils.PRODUCT_GROUPED)
                        {
                            if(params.hasOwnProperty('value')) {
                                params.value = params.items[0].price * qty;
                            }

                        }


                        this.fireEvent(event.name, event);
                    }
                }

            },

            onWooRemoveFromCartEvent: function (event) {

                this.fireEvent(event.name, event);

            },

            onEddAddToCartOnButtonEvent: function (download_id, price_index, qty) {
                if(!options.dynamicEvents.edd_add_to_cart_on_button_click.hasOwnProperty(this.tag()))
                    return;
                var event = Utils.clone(options.dynamicEvents.edd_add_to_cart_on_button_click[this.tag()]);


                if (window.pysEddProductData && window.pysEddProductData.hasOwnProperty(download_id)) {

                    var index;

                    if (price_index) {
                        index = download_id + '_' + price_index;
                    } else {
                        index = download_id;
                    }

                    if (window.pysEddProductData[download_id].hasOwnProperty(index)) {
                        if (window.pysEddProductData[download_id][index].hasOwnProperty('gtm')) {

                            Utils.copyProperties(window.pysEddProductData[download_id][index]['gtm'].params, event.params);
                            item = event.params.hasOwnProperty('ecommerce') ? event.params.ecommerce.items[0] : event.params.items[0];
                            // update items qty param
                            item.quantity = qty;

                            this.fireEvent(event.name,event);

                        }
                    }

                }

            },

            onEddRemoveFromCartEvent: function (event) {
                this.fireEvent(event.name, event);
            },
            onPageScroll: function (event) {
                this.fireEvent(event.name, event);
            },
            onTime: function (event) {
                this.fireEvent(event.name, event);
            },
        };

    }(options);


    var OpenAI = function (options) {

        let initialized = false,
            sentIdentity = null,
            identityWaitTimer = null,
            identityWaitExpired = false;

        /**
         * Send the server copy of an event.
         *
         */
        function sendOpenAIServerEvent(name, allData, data, eventId) {

            if (!options.hasOwnProperty('openai') || !options.openai.serverApiEnabled) {
                return;
            }

            let isApiDisabled = options.gdpr.all_disabled_by_api ||
                options.gdpr.openai_disabled_by_api ||
                options.gdpr.cookiebot_integration_enabled ||
                options.gdpr.consent_magic_integration_enabled ||
                options.gdpr.cookie_notice_integration_enabled ||
                options.gdpr.cookie_law_info_integration_enabled;

            if (!(options.ajaxForServerEvent || isApiDisabled)) {
                return;
            }

            let isStatic = allData.type === 'static' || allData.type === undefined,
                delay = allData.delay || 0;

            // PHP never collects a dynamic event, and it collects only delay == 0.
            let phpSkipped = !isStatic || delay > 0;

            // A static event is PHP's, unless the site is set to send static
            // events over AJAX — which is exactly when PHP steps aside.
            if (!phpSkipped
                && !options.ajaxForServerStaticEvent
                && !(allData.hasOwnProperty('ajaxFire') && allData.ajaxFire)) {
                return;
            }

            let params = {data: data};

            if (allData.params && allData.params.custom_event_name) {
                params.custom_event_name = allData.params.custom_event_name;
            }

            let json = {
                action: 'pys_openai_api_event',
                pixel: 'openai',
                event: name,
                event_slug: allData.e_id || '',
                ids: allData.pixelIds || options.openai.pixelIds,
                data: params,
                url: window.location.href,
                eventID: eventId,
                ajax_event: options.ajax_event
            };

            if (allData.hasOwnProperty('woo_order')) {
                json['woo_order'] = allData.woo_order;
            }

            if (allData.hasOwnProperty('edd_order')) {
                json['edd_order'] = allData.edd_order;
            }

            if (allData.hasOwnProperty('order_key') && allData.order_key) {
                json['order_key'] = allData.order_key;
            }

            let wait = name === 'page_viewed' ? 500 : 0;

            Utils.sendServerEventAfter(json, wait);
        }

        /**
         * Is the pixel in OpenAI's restricted mode?
         *
         */
        function optOutMode() {

            if ( options.openai && options.openai.opt_out ) {
                return true;
            }

            return !! ( options.gdpr
                && options.gdpr.consent_magic_integration_enabled
                && typeof CS_Data !== 'undefined'
                && Utils.csModeEnabled( CS_Data.cs_openai_opt_out_mode ) );
        }

        const SDK_DATA_FIELDS = {
            contents: ['type', 'amount', 'currency', 'contents'],
            custom: ['type', 'plan_id', 'amount', 'currency', 'contents'],
            customer_action: ['type', 'amount', 'currency'],
            plan_enrollment: ['type', 'plan_id', 'amount', 'currency', 'contents']
        };

        const SDK_ITEM_FIELDS = ['id', 'name', 'content_type', 'quantity', 'amount', 'currency'];

        function sdkInteger(value) {
            let number = typeof value === 'string' ? Number(value.trim()) : value;

            return typeof number === 'number' && isFinite(number) ? Math.round(number) : null;
        }

        function sdkCurrency(value) {
            return typeof value === 'string' && /^[A-Za-z]{3}$/.test(value) ? value : null;
        }

        function sdkText(value) {
            if (typeof value === 'string') {
                return value === '' ? null : value;
            }

            return typeof value === 'number' && isFinite(value) ? String(value) : null;
        }

        /**
         * One contents[] item, with only the keys the SDK documents.
         *
         * @param item              the item as configured or collected
         * @param eventHasCurrency  true when data.currency is set: an item amount
         *                          needs a currency, its own or the event's
         */
        function sdkSafeItem(item, eventHasCurrency) {

            if (!item || typeof item !== 'object' || Array.isArray(item)) {
                return null;
            }

            let safe = {};

            SDK_ITEM_FIELDS.forEach(function (field) {
                if (item[field] === undefined || item[field] === null || item[field] === '') {
                    return;
                }

                if (field === 'quantity' || field === 'amount') {
                    let number = sdkInteger(item[field]);

                    if (number !== null) {
                        safe[field] = number;
                    }

                    return;
                }

                if (field === 'currency') {
                    let currency = sdkCurrency(item.currency);

                    if (currency !== null) {
                        safe.currency = currency;
                    }

                    return;
                }

                let text = sdkText(item[field]);

                if (text !== null) {
                    safe[field] = text;
                }
            });

            if (safe.hasOwnProperty('amount') && !safe.hasOwnProperty('currency') && !eventHasCurrency) {
                delete safe.amount;
            }

            return Object.keys(safe).length ? safe : null;
        }

        /**
         * The event data, with only the fields the SDK documents for its shape.
         */
        function sdkSafeData(data) {

            if (!data || typeof data !== 'object') {
                return {};
            }

            let allowed = SDK_DATA_FIELDS[data.type];

            if (!allowed) {
                // An undocumented shape is the module's own bug, not the
                // payload's: hand it over untouched rather than empty it.
                return data;
            }

            let safe = {};

            allowed.forEach(function (field) {
                if (data[field] !== undefined && data[field] !== null && data[field] !== '') {
                    safe[field] = data[field];
                }
            });

            if (safe.hasOwnProperty('plan_id')) {
                let planId = sdkText(safe.plan_id);

                if (planId === null) {
                    delete safe.plan_id;
                } else {
                    safe.plan_id = planId;
                }
            }

            if (safe.hasOwnProperty('currency')) {
                let currency = sdkCurrency(safe.currency);

                if (currency === null) {
                    delete safe.currency;
                } else {
                    safe.currency = currency;
                }
            }

            if (safe.hasOwnProperty('amount')) {
                let amount = sdkInteger(safe.amount);

                // The SDK refuses an amount with no currency beside it.
                if (amount === null || !safe.hasOwnProperty('currency')) {
                    delete safe.amount;
                } else {
                    safe.amount = amount;
                }
            }

            if (safe.hasOwnProperty('contents')) {
                let items = Array.isArray(safe.contents)
                    ? safe.contents
                        .map(function (item) { return sdkSafeItem(item, safe.hasOwnProperty('currency')); })
                        .filter(function (item) { return item !== null; })
                    : [];

                if (items.length) {
                    safe.contents = items;
                } else {
                    delete safe.contents;
                }
            }

            return safe;
        }

        function fireEvent(name, allData) {

            if (typeof window.pys_disable_event_filter === "function" && window.pys_disable_event_filter(name, 'openai')) {
                return;
            }

            if (typeof window.oaiq !== 'function') {
                return;
            }

            let ids = (allData && allData.pixelIds && allData.pixelIds.length)
                ? allData.pixelIds
                : options.openai.pixelIds;

            if (!ids || ids.length === 0) {
                return;
            }

            let data = (allData.params && allData.params.data) ? Utils.clone(allData.params.data) : {};

            let eventOptions = {},
                eventId = Utils.generateUniqueId(allData);

            if (eventId) {
                eventOptions.event_id = eventId;
            }

            if (allData.params && allData.params.custom_event_name) {
                eventOptions.custom_event_name = allData.params.custom_event_name;
            }

            sendOpenAIServerEvent(name, allData, data, eventId);

            let browserData = sdkSafeData(data);

            if (optOutMode()) {
                eventOptions.opt_out = true;
            }

	        if (options.debug) {
                console.log('[OpenAI] ' + name, browserData, eventOptions, 'pixel_ids', ids);
            }

            ids.forEach(function (pixelId) {
                oaiq('measureSingle', pixelId, name, browserData, eventOptions);
            });

            let customEvent = new CustomEvent('openai_event_sent', {
                detail: {
                    eventName: name,
                    data: data,
                    options: eventOptions,
                    pixel_ids: ids
                }
            });
            window.dispatchEvent(customEvent);
        }

        /**
         * True while the visitor's identity is still in flight.
         */
        function identityPending() {
            return ! identityWaitExpired
                && ! options.dynamicDataApplied
                && !! options.dynamicDataUrl;
        }

        const OPENAI_USER_FIELDS = [
            'email_sha256',
            'phone_number_sha256',
            'external_id_sha256',
            'first_name_sha256',
            'last_name_sha256',
            'country',
            'city',
            'region',
            'postal_code'
        ];

        /**
         * OpenAI normalises more aggressively than the other pixels: the phone
         * is reduced to its national digit form (leading +, 00 and zeros
         * stripped, then length-validated), and names lose every punctuation
         * and whitespace character. Mirrors pys_openai_normalize_* in
         * modules/openai/function-helpers.php.
         */
        function openaiCookieIdentity() {

            let raw;

            try {
                raw = Utils.getAdvancedFormData() || {};
            } catch (e) {
                raw = {};
            }

            let phone = typeof raw.phone === 'string'
                ? raw.phone.trim().replace(/[\s().-]+/g, '')
                : '';

            if (!/^\+?[0-9]+$/.test(phone) || phone.indexOf('+0') === 0) {
                phone = '';
            } else {
                let international = phone.indexOf('+') === 0 || phone.indexOf('00') === 0;
                let national = phone.replace(/^\+?0*/, '');

                if (international && national.indexOf('1') === 0 && national.length !== 11) {
                    national = '';
                }

                phone = /^[1-9][0-9]{7,14}$/.test(national) ? national : '';
            }

            let normalizeName = function (value) {
                if (typeof value !== 'string' || value.length > 1024) {
                    return '';
                }
                let stripped = value.replace(/[!-\/:-@\[-`{-~\s]+/g, '').toLowerCase();
                return /\D/u.test(stripped) ? stripped : '';
            };

            return {
                email: Utils.AdvancedMatching.normalizeEmail(raw.email || ''),
                phone: phone,
                first_name: normalizeName(raw.first_name || ''),
                last_name: normalizeName(raw.last_name || '')
            };
        }

        /**
         * The identity to hand the SDK, built from whatever is known right now.
         */
        function buildAdvancedMatchingUser() {

            let user = {};

            if (options.openai.hasOwnProperty('advanced_matching')) {

                let matching = options.openai.advanced_matching;

                OPENAI_USER_FIELDS.forEach(function (field) {
                    let value = matching[field];

                    if (typeof value === 'string' && value.length > 0) {
                        user[field] = value;
                    }
                });
            }

            Utils.AdvancedMatching.merge(user, {
                email_sha256:        { field: 'email',      hash: true },
                phone_number_sha256: { field: 'phone',      hash: true },
                first_name_sha256:   { field: 'first_name', hash: true },
                last_name_sha256:    { field: 'last_name',  hash: true }
            }, openaiCookieIdentity());

            let externalIdAllowed = options.send_external_id
                && Utils.externalIdConsentGiven()
                && ! ( options.gdpr && options.gdpr.externalID_disabled_by_api )
                && ! ( options.cookie
                    && ( options.cookie.disabled_all_cookie
                        || options.cookie.externalID_disabled_by_api ) );

            if (!Utils.externalIdConsentGiven()) {
                // also drops a value the page printed in
                delete user.external_id_sha256;
            }

            if (!user.hasOwnProperty('external_id_sha256')
                && externalIdAllowed
                && typeof sha256 === 'function'
                && Cookies.get('pbid')) {
                user.external_id_sha256 = sha256(Cookies.get('pbid'));
            }

            return user;
        }

        /**
         * Public API
         */
        return {
            tag: function () {
                return "openai";
            },
            isEnabled: function () {
                return options.hasOwnProperty('openai');
            },
            disable: function () {
                initialized = false;

                if (typeof window.oaiq === 'function') {
                    oaiq('consent', false);
                }
            },

            loadPixel: function () {

                if (initialized || !this.isEnabled() || !Utils.consentGiven('openai')) {
                    return;
                }

                let ids = options.openai.pixelIds;

                if (!ids || ids.length === 0) {
                    return;
                }

                if (identityPending()) {

                    if (identityWaitTimer === null) {
                        identityWaitTimer = setTimeout(function () {
                            identityWaitExpired = true;

                            if (window.pys && window.pys.OpenAI) {
                                window.pys.OpenAI.loadPixel();
                            }
                        }, 3000);
                    }

                    return;
                }

                if (identityWaitTimer !== null) {
                    clearTimeout(identityWaitTimer);
                    identityWaitTimer = null;
                }

                !function (w, d, s, u) {
                    if (w.oaiq) return;
                    var q = function () {
                        q.q.push(arguments);
                    };
                    q.q = [];
                    w.oaiq = q;
                    var js = d.createElement(s);
                    js.async = true;
                    js.src = u;
                    var f = d.getElementsByTagName(s)[0];
                    f.parentNode.insertBefore(js, f);
                }(window, document, 'script', 'https://bzrcdn.openai.com/sdk/oaiq.min.js');

                let user = buildAdvancedMatchingUser();

                if (Object.keys(user).length > 0) {
                    sentIdentity = JSON.stringify(user);
                }

                ids.forEach(function (pixelId) {
                    let initOptions = {
                        pixelId: pixelId
                    };

                    if (options.openai.debug) {
                        initOptions.debug = true;
                    }

                    if (Object.keys(user).length > 0) {
                        initOptions.user = user;
                    }

                    oaiq('init', initOptions);
                });

                oaiq('consent', true);

                initialized = true;

                Utils.fireStaticEvents('openai');
            },

            /**
             * Hand the SDK an identity that arrived after the pixel was already initialised.
             */
            refreshAdvancedMatching: function () {

                if (!initialized || !this.isEnabled() || typeof window.oaiq !== 'function') {
                    return;
                }

                let user = buildAdvancedMatchingUser();

                if (Object.keys(user).length === 0) {
                    return;
                }

                let identity = JSON.stringify(user);

                if (identity === sentIdentity) {
                    return;
                }

                sentIdentity = identity;

                let ids = options.openai.pixelIds || [];

                ids.forEach(function (pixelId) {
                    oaiq('init', {pixelId: pixelId, user: user});
                });
            },

            fireEvent: function (name, data) {

                if (!initialized || !this.isEnabled()) {
                    return false;
                }

                fireEvent(name, data);

                return true;
            },

            /**
             * Add to cart from a listing button. The event is registered once with
             * a placeholder payload; the real one is substituted here from the
             * per-product data the server printed.
             */
            onWooAddToCartOnButtonEvent: function (product_id) {

                if (!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag())) {
                    return;
                }
                if (!window.pysWooProductData || !window.pysWooProductData.hasOwnProperty(product_id)) {
                    return;
                }
                if (!window.pysWooProductData[product_id].hasOwnProperty(this.tag())) {
                    return;
                }

                let productData = window.pysWooProductData[product_id][this.tag()];
                let event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                Utils.copyProperties(productData['params'], event.params);

                if (productData.hasOwnProperty('pixelIds')) {
                    event.pixelIds = productData['pixelIds'];
                }

                this.fireEvent(event.name, event);
            },

            /**
             * Add to cart from a single product page, where the visitor picks the
             * quantity.
             */
            onWooAddToCartOnSingleEvent: function (product_id, qty, product_type, is_external, $form) {

                if (!options.dynamicEvents.woo_add_to_cart_on_button_click.hasOwnProperty(this.tag())) {
                    return;
                }
                // The click handler passes the parent id from input[name="add-to-cart"];
                // the selected variation lives in its own hidden input. Without this swap
                // OpenAI reported the parent while facebook, ga and gtm all reported the
                // variation, even though wooVariableAsSimple was off.
                if (product_type === Utils.PRODUCT_VARIABLE && !options.openai.wooVariableAsSimple) {
                    product_id = parseInt($form.find('input[name="variation_id"]').val());
                }
                if (!window.pysWooProductData || !window.pysWooProductData.hasOwnProperty(product_id)) {
                    return;
                }
                if (!window.pysWooProductData[product_id].hasOwnProperty(this.tag())) {
                    return;
                }

                let event = Utils.clone(options.dynamicEvents.woo_add_to_cart_on_button_click[this.tag()]);

                Utils.copyProperties(window.pysWooProductData[product_id][this.tag()]['params'], event.params);

                // The server priced one unit; scale the quantity and the money that
                // depends on it. Amounts are already integer minor units, so the
                // multiplication stays integral. A global value is a fixed number
                // per event and is left alone.
                if (qty && event.params && event.params.data) {
                    let data = event.params.data;

                    if (Array.isArray(data.contents)) {
                        data.contents.forEach(function (item) {
                            item.quantity = qty;
                        });
                    }

                    if (typeof data.amount === 'number'
                        && options.woo.addToCartOnButtonValueEnabled
                        && options.woo.addToCartOnButtonValueOption !== 'global') {
                        data.amount = Math.round(data.amount * qty);
                    }
                }

                this.fireEvent(event.name, event);
            },

            /**
             * Add to cart from an EDD button. Downloads with price variations are
             * keyed as "<download_id>_<price_index>".
             */
            onEddAddToCartOnButtonEvent: function (download_id, price_index, qty) {

                if (!options.dynamicEvents.edd_add_to_cart_on_button_click.hasOwnProperty(this.tag())) {
                    return;
                }
                if (!window.pysEddProductData || !window.pysEddProductData.hasOwnProperty(download_id)) {
                    return;
                }

                let index = price_index ? download_id + '_' + price_index : download_id;

                if (!window.pysEddProductData[download_id].hasOwnProperty(index)) {
                    return;
                }
                if (!window.pysEddProductData[download_id][index].hasOwnProperty(this.tag())) {
                    return;
                }

                let event = Utils.clone(options.dynamicEvents.edd_add_to_cart_on_button_click[this.tag()]);

                Utils.copyProperties(window.pysEddProductData[download_id][index][this.tag()].params, event.params);

                // Same as the Woo handler: the server priced one unit.
                if (qty && event.params && event.params.data) {
                    let data = event.params.data;

                    if (Array.isArray(data.contents)) {
                        data.contents.forEach(function (item) {
                            item.quantity = qty;
                        });
                    }

                    if (typeof data.amount === 'number'
                        && options.edd.addToCartOnButtonValueEnabled
                        && options.edd.addToCartOnButtonValueOption !== 'global') {
                        data.amount = Math.round(data.amount * qty);
                    }
                }

                this.fireEvent(event.name, event);
            },
        };

    }(options);

    var getPixelBySlag = function getPixelBySlag(slug) {
        switch (slug) {
            case "facebook": return window.pys.Facebook;
            case "ga": return window.pys.Analytics;
            case "gtm": return window.pys.GTM;
            case "bing": return window.pys.Bing;
            case "pinterest": return window.pys.Pinterest;
	        case "reddit": return window.pys.Reddit;
	        case "openai": return window.pys.OpenAI;
        }
    }

    window.pys = window.pys || {};
    window.pys.Facebook = Facebook;
    window.pys.Analytics = Analytics;
    window.pys.GTM = GTM;
    window.pys.OpenAI = OpenAI;
    window.pys.Utils = Utils;
    window.pys.getPixelBySlag = getPixelBySlag;

    // Allow external scripts (e.g. generatePixelCode fragments) to refresh
    // the uniqueId cache for a given event key, so that each new add_to_cart
    // action gets a fresh shared ID across all pixels.
    window.pys.setEventUniqueId = function(idKey, newId) {
        uniqueId[idKey] = newId;
    };

    // Export getPixelBySlag globally for backward compatibility
    window.getPixelBySlag = getPixelBySlag;


    function pysNormalInit() {

        if($("#pys_late_event").length > 0) {
            var dirAttr = $("#pys_late_event").attr("dir");
            if (dirAttr) {
                try {
                    var events = JSON.parse(dirAttr);
                } catch (e) {
                    console.warn("Invalid JSON in pys_late_event dir attribute:", e);
                }
            } else {
                console.warn("pys_late_event dir attribute is undefined or empty");
            }
            if (events) {
                for (var key in events) {
                    var event = {};
                    event[events[key].e_id] = [events[key]];
                    if (options.staticEvents.hasOwnProperty(key)) {
                        Object.assign(options.staticEvents[key], event);
                    } else {
                        options.staticEvents[key] = event;
                    }
                }
            }
        }

        var Pinterest = Utils.setupPinterestObject();
        var Bing = Utils.setupBingObject();
	    var Reddit = Utils.setupRedditObject();

        if(options.hasOwnProperty('cookie'))
        {
            if(options.cookie.externalID_disabled_by_api || options.cookie.disabled_all_cookie)
            {
                Cookies.remove('pbid', { path: '/',domain: cookieDomain() })
            }
            if(options.cookie.disabled_advanced_form_data_cookie || options.cookie.disabled_all_cookie)
            {
                // Removed twice on purpose: PHP writes this cookie host-only
                // until pys_cd is reported (or permanently, on a site whose
                // front end never reaches manageCookies()), while this script
                // writes/deletes it at cookieDomain(). A host-only cookie and
                // a domain-scoped one of the same name are separate jar
                // entries, and a delete only matches the scope it names — so
                // both scopes are cleared rather than guessed at.
                // `domain: ''` is deliberate: js-cookie 2.1.3 treats a falsy
                // Domain as "omit the attribute" (host-only delete), so it's
                // written explicitly rather than left off.
                // In Free this matters more than in Pro: there is no JS
                // writer for this cookie at all, so PHP is its only writer
                // and the host-only copy is the only copy a pending site
                // ever has.
                Cookies.remove('pys_advanced_form_data', { path: '/',domain: cookieDomain() })
                Cookies.remove('pys_advanced_form_data', { path: '/',domain: '' })
            }
            if(options.cookie.disabled_landing_page_cookie || options.cookie.disabled_all_cookie)
            {
                Cookies.remove('pys_landing_page', { path: '/',domain: cookieDomain() })
                Cookies.remove('last_pys_landing_page', { path: '/',domain: cookieDomain() })
            }
            if(options.cookie.disabled_trafficsource_cookie || options.cookie.disabled_all_cookie)
            {
                Cookies.remove('pysTrafficSource', { path: '/',domain: cookieDomain() })
                Cookies.remove('last_pysTrafficSource', { path: '/',domain: cookieDomain() })
            }
            if(options.cookie.disabled_first_visit_cookie || options.cookie.disabled_all_cookie)
            {
                Cookies.remove('pys_first_visit', { path: '/',domain: cookieDomain() })

            }
            if(options.cookie.disabled_utmTerms_cookie || options.cookie.disabled_all_cookie)
            {
                $.each(Utils.utmTerms, function (index, name) {
                    Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                });
                $.each(Utils.utmTerms, function (index, name) {
                    Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                });
            }
            if(options.cookie.disabled_utmId_cookie || options.cookie.disabled_all_cookie)
            {
                $.each(Utils.utmId,function(index,name) {
                    Cookies.remove('pys_' + name, { path: '/',domain: cookieDomain() })
                })
                $.each(Utils.utmId,function(index,name) {
                    Cookies.remove('last_pys_' + name, { path: '/',domain: cookieDomain() })
                });
            }
        }


        // Exactly one manageCookies() per init, and under a consent
        // integration only once consent is on record. The old fall-through
        // ran it a second time under CookieYes, racing two pbid requests, and
        // ran it before any consent when no CookieYes cookie existed yet.
        // external_id itself does not depend on this: the visitor key is
        // computed server-side without a cookie.
        var cookiesManaged = false;

        if (options.gdpr.cookie_law_info_integration_enabled) {
            // 047: PixelYourSite cookies follow their own CookieYes category
            // ("necessary" by default: written from the first page).
            if ( Utils.consentGiven( 'pys_cookies', true, true ) ) {
                Utils.manageCookies();
                cookiesManaged = true;
            }
        }

        if ( ! cookiesManaged ) {
            if ( options.gdpr.consent_magic_integration_enabled && typeof CS_Data !== "undefined" ) {
                if ( CS_Data.cs_script_cat.pys == CS_Data.cs_necessary_cat_id || CS_Data.cs_script_cat.pys == 0 ) {
                    Utils.manageCookies();
                } else if ( Cookies.get( 'cs_enabled_cookie_term' + CS_Data.test_prefix + '_' + CS_Data.cs_script_cat.pys ) == 'yes' ) {
                    Utils.manageCookies();
                }
            } else if ( wcaActive() ) {
                // WP Consent API (047): when the banner still has to define the
                // consent type, the callback in setupGdprCallbacks() does this.
                if ( Utils.consentGiven( 'pys_cookies', true, true ) ) {
                    Utils.manageCookies();
                }
            } else if ( ! options.gdpr.cookie_law_info_integration_enabled ) {
                Utils.manageCookies();
            }
        }

        Utils.setupGdprCallbacks();
        // page scroll event
        if ( options.dynamicEvents.hasOwnProperty("automatic_event_scroll")
        ) {

            var singlePageScroll = function () {


                var docHeight = $(document).height() - $(window).height();
                var isFired = false;

                if (options.dynamicEvents.hasOwnProperty("automatic_event_scroll")) {
                    var pixels = Object.keys(options.dynamicEvents.automatic_event_scroll);
                    for(var i = 0;i<pixels.length;i++) {
                        var event = Utils.clone(options.dynamicEvents.automatic_event_scroll[pixels[i]]);
                        var scroll = Math.round(docHeight * event.scroll_percent / 100)// convert % to absolute positions

                        if(scroll < $(window).scrollTop()) {
	                        if ( pixels[i] !== 'reddit') {
		                        Utils.copyProperties( Utils.getRequestParams(), event.params );
	                        }
	                        getPixelBySlag( pixels[ i ] ).onPageScroll( event );
                            isFired = true
                        }
                    }
                }
                if(isFired) {
                    $(document).off("scroll",singlePageScroll);
                }
            }
            $(document).on("scroll",singlePageScroll);
        }


        if (options.dynamicEvents.hasOwnProperty("automatic_event_time_on_page")) {
            var pixels = Object.keys(options.dynamicEvents.automatic_event_time_on_page);
            var time = options.dynamicEvents.automatic_event_time_on_page[pixels[0]].time_on_page; // the same for all pixel
            setTimeout(function(){
                for(var i = 0;i<pixels.length;i++) {
                    var event = Utils.clone(options.dynamicEvents.automatic_event_time_on_page[pixels[i]]);

	                if ( pixels[i] !== 'reddit') {
		                Utils.copyProperties(Utils.getRequestParams(), event.params);
	                }
                    getPixelBySlag(pixels[i]).onTime(event);
                }
            },time*1000);
        }

        // setup Click Event
        if (options.dynamicEvents.hasOwnProperty("automatic_event_download")) {

            $(document).onFirst('click', 'a, button, input[type="button"], input[type="submit"]', function (e) {

                var $elem = $(this);

                // Download
                if(options.dynamicEvents.hasOwnProperty("automatic_event_download")
                ) {
                    var isFired = false;
                    if ($elem.is('a')) {
                        var href = $elem.attr('href');
                        if (typeof href !== "string") {
                            return;
                        }
                        href = href.trim();
                        var extension = Utils.getLinkExtension(href);
                        var track_download = false;

                        if (extension.length > 0) {

                            if(options.dynamicEvents.hasOwnProperty("automatic_event_download") ) {
                                var pixels = Object.keys(options.dynamicEvents.automatic_event_download);
                                for (var i = 0; i < pixels.length; i++) {
                                    var event = Utils.clone(options.dynamicEvents.automatic_event_download[pixels[i]]);
                                    var extensions = event.extensions;
                                    if (extensions.includes(extension)) {

                                        if( pixels[i] == "tiktok" || pixels[i] == "reddit" ) {
                                            getPixelBySlag(pixels[i]).fireEvent(event.name, event);
                                        } else {
                                            if (options.enable_remove_download_url_param) {
                                                href = stripUrlQuery(href);
                                            }
                                            event.params.download_url = href;
                                            event.params.download_type = extension;
                                            event.params.download_name = Utils.getLinkFilename(href);
                                            getPixelBySlag(pixels[i]).onDownloadEvent(event);
                                        }

                                        isFired = true;
                                    }
                                }
                            }
                        }
                    }
                    if(isFired) { // prevent duplicate events on the same element
                        return;
                    }
                }
            });
        }


        // setup Dynamic events
        $.each(options.triggerEventTypes, function (triggerType, events) {

            $.each(events, function (eventId, triggers) {

                switch (triggerType) {
                    case 'url_click':
                        //@see: Utils.setupURLClickEvents()
                        break;

                    case 'css_click':
                        Utils.setupCSSClickEvents(eventId, triggers);
                        break;

                    case 'css_mouseover':
                        Utils.setupMouseOverClickEvents(eventId, triggers);
                        break;

                    case 'scroll_pos':
                        Utils.setupScrollPosEvents(eventId, triggers);
                        break;
                    case 'comment':
                        Utils.setupCommentEvents(eventId, triggers);
                        break;
                }

            });

        });
        // setup WooCommerce events
        if (options.woo.enabled) {

            // WooCommerce AddToCart
            if (options.dynamicEvents.hasOwnProperty("woo_add_to_cart_on_button_click")
                && options.woo.hasOwnProperty("addToCartCatchMethod")
                && options.woo.addToCartCatchMethod === "add_cart_js"
            ) {

                // Loop, any kind of "simple" product, except external
                $('.add_to_cart_button:not(.product_type_variable,.product_type_bundle,.single_add_to_cart_button)').on("click",function (e) {

                    var product_id = $(this).data('product_id');
                    if (typeof product_id !== 'undefined') {
                        if (options.dynamicEvents.hasOwnProperty("woo_add_to_cart_on_button_click")) {
                            var tmpEventID = pys_generate_token();
                            $.each(options.dynamicEvents.woo_add_to_cart_on_button_click, function (i, tag) {
                                tag.eventID = tmpEventID;
                                // Also refresh the uniqueId cache so server-API path
                                // (ajaxForServerStaticEvent) gets the same fresh ID.
                                var idKey = tag.hasOwnProperty('custom_event_post_id') ? tag.custom_event_post_id : tag.e_id;
                                uniqueId[idKey] = tmpEventID;
                            });
                        }
                        if (typeof product_id !== 'undefined') {
                            Facebook.onWooAddToCartOnButtonEvent(product_id);
                            Analytics.onWooAddToCartOnButtonEvent(product_id);
                            GTM.onWooAddToCartOnButtonEvent(product_id);
                            Pinterest.onWooAddToCartOnButtonEvent(product_id);
                            Bing.onWooAddToCartOnButtonEvent(product_id);
	                        Reddit.onWooAddToCartOnButtonEvent(product_id);
                            OpenAI.onWooAddToCartOnButtonEvent(product_id);
                        }
                    }
                });

                // Single Product
                // tap try to https://stackoverflow.com/questions/30990967/on-tap-click-event-firing-twice-how-to-avoid-it
                //  $(document) not work
                $('body').onFirst('click','button.single_add_to_cart_button,.single_add_to_cart_button',function (e) {

                    var $button = $(this);

                    if ($button.hasClass('disabled')) {
                        return;
                    }

                    var $form = $button.closest('form');

                    var product_type = Utils.PRODUCT_SIMPLE;

                    if ($form.length === 0) {
                        return ;
                    } else if ($form.hasClass('variations_form')) {
                        product_type = Utils.PRODUCT_VARIABLE;
                    } else if($form.hasClass('bundle_form')) {
                        product_type = Utils.PRODUCT_BUNDLE;
                    } else if($form.hasClass('grouped_form')) {
                        product_type = Utils.PRODUCT_GROUPED;
                    }




                    var product_id;
                    var qty;

                    if (product_type === Utils.PRODUCT_GROUPED) {
                        qty = 1;
                        product_id = parseInt($form.find('*[name="add-to-cart"]').val());
                    } else if (product_type === Utils.PRODUCT_VARIABLE) {
                        product_id = parseInt($form.find('*[name="add-to-cart"]').val());
                        var qtyTag = $form.find('input[name="quantity"]');
                        if(qtyTag.length <= 0) {
                            qtyTag = $form.find('select[name="quantity"]');
                        }
                        qty = parseInt(qtyTag.val());
                    } else {
                        product_id = parseInt($form.find('*[name="add-to-cart"]').val());
                        var qtyTag = $form.find('input[name="quantity"]');
                        if(qtyTag.length <= 0) {
                            qtyTag = $form.find('select[name="quantity"]');
                        }
                        qty = parseInt(qtyTag.val());
                    }

                    if(options.dynamicEvents.hasOwnProperty("woo_add_to_cart_on_button_click")){
                        var tmpEventID = pys_generate_token();
                        $.each(options.dynamicEvents.woo_add_to_cart_on_button_click, function (i, tag) {
                            tag.eventID = tmpEventID;
                            // Also refresh the uniqueId cache so server-API path
                            // (ajaxForServerStaticEvent) gets the same fresh ID.
                            var idKey = tag.hasOwnProperty('custom_event_post_id') ? tag.custom_event_post_id : tag.e_id;
                            uniqueId[idKey] = tmpEventID;
                        });
                    }

                    Facebook.onWooAddToCartOnSingleEvent(product_id, qty, product_type, $form);
                    Analytics.onWooAddToCartOnSingleEvent(product_id, qty, product_type, $form);

                    GTM.onWooAddToCartOnSingleEvent(product_id, qty, product_type, $form);

                    Pinterest.onWooAddToCartOnSingleEvent(product_id, qty, product_type, false, $form);
                    Bing.onWooAddToCartOnSingleEvent(product_id, qty, product_type, false, $form);
	                Reddit.onWooAddToCartOnSingleEvent(product_id, qty, product_type, false, $form);
                    OpenAI.onWooAddToCartOnSingleEvent(product_id, qty, product_type, false, $form);

                });

            }

            // WooCommerce RemoveFromCart
            if (options.dynamicEvents.hasOwnProperty("woo_remove_from_cart")) {

                $('body').on('click', options.woo.removeFromCartSelector, function (e) {

                    var $a = $(e.currentTarget),
                        href = $a.attr('href');

                    // extract cart item hash from remove button URL
                    var regex = new RegExp("[\\?&]remove_item=([^&#]*)"),
                        results = regex.exec(href);

                    if (results !== null) {

                        var item_hash = results[1];

                        if (options.dynamicEvents["woo_remove_from_cart"].hasOwnProperty(item_hash)) {
                            var events = options.dynamicEvents["woo_remove_from_cart"][item_hash];
                            Utils.fireEventForAllPixel("onWooRemoveFromCartEvent",events)
                        }

                    }

                });
            }
        }

        // setup EDD events
        if (options.edd.enabled) {

            // EDD AddToCart
            if (options.dynamicEvents.hasOwnProperty("edd_add_to_cart_on_button_click")) {

                $('form.edd_download_purchase_form .edd-add-to-cart').on("click",function (e) {

                    var $button = $(this);
                    var $form = $button.closest('form');
                    var variable_price = $button.data('variablePrice'); // yes/no
                    var price_mode = $button.data('priceMode'); // single/multi
                    var ids = [];
                    var quantities = [];
                    var qty;
                    var id;

                    if (variable_price === 'yes' && price_mode === 'multi') {

                        id = $form.find('input[name="download_id"]').val();

                        // get selected variants
                        $.each($form.find('input[name="edd_options[price_id][]"]:checked'), function (i, el) {
                            ids.push(id + '_' + $(el).val());
                        });

                        // get qty for selected variants
                        $.each(ids, function (i, variant_id) {

                            var variant_index = variant_id.split('_', 2);
                            qty = $form.find('input[name="edd_download_quantity_' + variant_index[1] + '"]').val();

                            if (typeof qty !== 'undefined') {
                                quantities.push(qty);
                            } else {
                                quantities.push(1);
                            }

                        });

                    } else if (variable_price === 'yes' && price_mode === 'single') {

                        id = $form.find('input[name="download_id"]').val();
                        ids.push(id + '_' + $form.find('input[name="edd_options[price_id][]"]:checked').val());

                        qty = $form.find('input[name="edd_download_quantity"]').val();

                        if (typeof qty !== 'undefined') {
                            quantities.push(qty);
                        } else {
                            quantities.push(1);
                        }

                    } else {

                        ids.push($button.data('downloadId'));

                        qty = $form.find('input[name="edd_download_quantity"]').val();

                        if (typeof qty !== 'undefined') {
                            quantities.push(qty);
                        } else {
                            quantities.push(1);
                        }
                    }

                    // fire event for each download/variant
                    $.each(ids, function (i, download_id) {

                        var q = parseInt(quantities[i]);
                        var variant_index = download_id.toString().split('_', 2);
                        var price_index;

                        if (variant_index.length === 2) {
                            download_id = variant_index[0];
                            price_index = variant_index[1];
                        }

                        Facebook.onEddAddToCartOnButtonEvent(download_id, price_index, q);
                        Analytics.onEddAddToCartOnButtonEvent(download_id, price_index, q);
                        GTM.onEddAddToCartOnButtonEvent(download_id, price_index, q);
                        Pinterest.onEddAddToCartOnButtonEvent(download_id, price_index, q);
                        Bing.onEddAddToCartOnButtonEvent(download_id, price_index, q);
	                    Reddit.onEddAddToCartOnButtonEvent(download_id, price_index, q);
                        OpenAI.onEddAddToCartOnButtonEvent(download_id, price_index, q);
                    });

                });

            }


            // EDD RemoveFromCart
            if (options.dynamicEvents.hasOwnProperty("edd_remove_from_cart") ) {

                $('form#edd_checkout_cart_form .edd_cart_remove_item_btn').on("click",function (e) {

                    var href = $(this).attr('href');
                    if(href) {
                        var key = href.substring(href.indexOf('=') + 1).charAt(0);
                        if (options.dynamicEvents.edd_remove_from_cart.hasOwnProperty(key)) {
                            var events = options.dynamicEvents.edd_remove_from_cart[key];
                            Utils.fireEventForAllPixel("onEddRemoveFromCartEvent",events)
                        }
                    }
                });

            }

        }

        // setup Comment Event
        if (options.dynamicEvents.hasOwnProperty("automatic_event_comment")
        ) {

            $('form.comment-form').on("submit",function () {
                if (options.dynamicEvents.hasOwnProperty("automatic_event_comment")) {
                    var pixels = Object.keys(options.dynamicEvents.automatic_event_comment);
                    for (var i = 0; i < pixels.length; i++) {
	                    var event = Utils.clone(options.dynamicEvents.automatic_event_comment[pixels[i]]);
	                    if ( pixels[i] !== 'reddit') {
		                    Utils.copyProperties(Utils.getRequestParams(), event.params);
	                    }
                        getPixelBySlag(pixels[i]).onCommentEvent(event);
                    }
                }
            });

        }


        // setup Form Event
        if ( options.dynamicEvents.hasOwnProperty("automatic_event_form")) {

            // MailPoet submits by AJAX only when its endpoint is on this host; otherwise
            // the form posts natively and is counted on submit.
            var mailPoetUsesAjax = function () {
                var url = window.MailPoetForm && window.MailPoetForm.ajax_url;
                if (!url) {
                    return false;
                }
                var a = document.createElement('a');
                a.href = url;
                return a.hostname === window.location.hostname;
            };

            $(document).onFirst('submit', 'form', function (e) {

                var $form = $(this);

                // exclude WP forms
                const formClass = $form.attr('class') || '';
                const formRole = ($form.attr('role') || '').toLowerCase();
                const formId = $form.attr('id');

                if (
                    $form.hasClass('comment-form') ||
                    $form.hasClass('search-form') ||
                    $form.hasClass('woocommerce-ordering') ||
                    formClass.toLowerCase().includes('search') || formClass.toLowerCase().includes('add-to-cart') ||
                    formRole === 'search' ||
                    formId === 'adminbarsearch'
                ) {
                    return;
                }

                // exclude Woo forms
                if ($form.hasClass('woocommerce-product-search') || $form.hasClass('cart') || $form.hasClass('woocommerce-cart-form') ||
                    $form.hasClass('woocommerce-shipping-calculator') || $form.hasClass('checkout') || $form.hasClass('checkout_coupon')) {
                    return;
                }

                // exclude EDD forms
                if ($form.hasClass('edd_form') || $form.hasClass('edd_download_purchase_form')) {
                    return;
                }
// exclude CF7 forms
                if ($form.hasClass('wpcf7-form')) {
                    return;
                }
                // exclude Forminator forms
                if ($form.hasClass('forminator-custom-form') || $form.hasClass('forminator_ajax')) {
                    return;
                }
                // exclude WPforms forms
                if ($form.hasClass('wpforms-form') || $form.hasClass('wpforms-ajax-form')) {
                    return;
                }
                // exclude AJAX Formidable forms: reported by frmFormComplete below
                if ($form.hasClass('frm-show-form') && $form.hasClass('frm_ajax_submit')) {
                    return;
                }
                // exclude Ninja Forms forms
                if ($form.parent().hasClass('nf-form-layout')) {
                    return;
                }
                // exclude Fluent forms
                if ($form.hasClass('frm-fluent-form')) {
                    return;
                }

                if (($form.hasClass('mc4wp-form') && !$form.is('[data-pys-redirect]')) || $form.hasClass('srfm-form')
                    || $form.hasClass('kb-advanced-form') || ($form.hasClass('mailpoet_form') && mailPoetUsesAjax())
                    || $form.hasClass('metform-form-content') || $form.closest('.mf-form-wrapper').length) {
                    return;
                }
                if(!options.enable_success_send_form) {
                    var params = {
                        form_id: $form.attr('id'),
                        form_class: $form.attr('class'),
                        text: $form.find('[type="submit"]').is('input') ?
                            $form.find('[type="submit"]').val() : $form.find('[type="submit"]').text()
                    };

                    if (options.dynamicEvents.hasOwnProperty("automatic_event_form")) {
                        var pixels = Object.keys(options.dynamicEvents.automatic_event_form);
                        for (var i = 0; i < pixels.length; i++) {
                            var event = Utils.clone(options.dynamicEvents.automatic_event_form[pixels[i]]);

	                        if (pixels[i] === "tiktok" || pixels[i] === "reddit") {
                                getPixelBySlag(pixels[i]).fireEvent(event.name, event);
                            } else {
                                Utils.copyProperties(params, event.params,)
                                Utils.copyProperties(Utils.getRequestParams(), event.params);
                                getPixelBySlag(pixels[i]).onFormEvent(event);
                            }
                        }
                    }
                }
            });

            document.addEventListener( 'wpcf7mailsent', function( event ) {
                var form_id = event.detail.contactFormId;
                sendFormAction($(event.target), form_id);
            }, false );
            //Forminator
            $(document).on( 'forminator:form:submit:success', function( event ){
                var form_id = $(event.target).find('input[name="form_id"]').val();
                sendFormAction($(event.target), form_id);
            });

            //WPForm
            $('form.wpforms-form').on('wpformsAjaxSubmitSuccess', (event) => {
                var form_id = $(event.target).attr('data-formid');
                sendFormAction($(event.target), form_id);
            })
            // Formidable AJAX forms: a message or a redirect (a new tab keeps this page)
            $(document).on('frmFormComplete frmBeforeFormRedirect', function (event, form, response) {
                if (event.type === 'frmBeforeFormRedirect' && response && response.openInNewTab) {
                    return;
                }
                sendFormAction($(form), $(form).find('input[name="form_id"]').val());
            });
            // Ninja Forms
            $(document).onFirst('nfFormSubmitResponse', function (event, data) {
                const form_id = data.response.data.form_id;
                sendFormAction($(event.target), form_id);
            });

            var fluentForms = $('form.frm-fluent-form');
            fluentForms.each(function() {
                var $form = $(this);
                $form.on('fluentform_submission_success', function(event) {
                    var $formItem = $(this);
                    var form_id = $formItem.attr('data-form_id');
                    sendFormAction($(event.target), form_id);
                });
            });

            // Form plugins below report a confirmed submission in the browser.
            // A tracking error must never break the plugin that called the listener.
            var guardFormListener = function (name, listener) {
                return function () {
                    try {
                        return listener.apply(this, arguments);
                    } catch (e) {
                        if (options.debug) {
                            console.warn('[PYS] ' + name + ' listener:', e);
                        }
                    }
                };
            };

            // Mailchimp for WordPress: the form reloads its page, where the plugin
            // emits 'subscribed' on window load; premium AJAX forms emit it without
            // a reload. A form with a redirect is counted on submit (generic handler).
            try {
                if ((window.mc4wp && !window.mc4wp.nodeType) || window.mc4wp_submitted_form || document.querySelector('.mc4wp-form')) {
                    var mc4wpSubmitted = window.mc4wp_submitted_form,
                        mc4wpReloadId = mc4wpSubmitted && mc4wpSubmitted.id && !mc4wpSubmitted.errors
                            && (mc4wpSubmitted.event === 'subscribed' || mc4wpSubmitted.event === 'updated_subscriber')
                            ? String(mc4wpSubmitted.id) : '',
                        mc4wpReloadSent = false;
                    var mc4wpFire = function (formId, element) {
                        if (!formId || $(element).is('[data-pys-redirect]')) {
                            return;
                        }
                        // The submission that reloaded this page is reported on window load,
                        // when a pixel may still wait for consent: it is queued until loaded.
                        // It is sent once, whether read from the plugin's record or its event.
                        if (formId === mc4wpReloadId) {
                            if (mc4wpReloadSent === 'once') {
                                mc4wpReloadSent = true;
                                return;
                            }
                            if (!mc4wpReloadSent) {
                                mc4wpReloadSent = 'once';
                                sendFormAction($(element), formId, true);
                                return;
                            }
                        }
                        sendFormAction($(element), formId);
                    };
                    // The plugin's documented queue, usable before its script has loaded.
                    if (!window.mc4wp || typeof window.mc4wp !== 'object' || window.mc4wp.nodeType) {
                        window.mc4wp = { listeners: [] };
                    }
                    if (!window.mc4wp.forms || typeof window.mc4wp.forms.on !== 'function') {
                        window.mc4wp.listeners = window.mc4wp.listeners || [];
                        window.mc4wp.forms = {
                            on: function (evt, cb) {
                                window.mc4wp.listeners.push({ event: evt, callback: cb });
                            }
                        };
                    }
                    window.mc4wp.forms.on('subscribed', guardFormListener('Mailchimp for WordPress', function (form) {
                        if (form && form.id) {
                            mc4wpFire(String(form.id), form.element);
                        }
                    }));
                    // Init after window load (dynamic options first): the plugin's emission
                    // is over, its own record of the submission is read instead.
                    if (document.readyState === 'complete' && mc4wpReloadId) {
                        mc4wpFire(mc4wpReloadId, document.getElementById(mc4wpSubmitted.element_id));
                    }
                }
            } catch (e) {
                if (options.debug) {
                    console.warn('[PYS] Mailchimp for WordPress listener:', e);
                }
            }

            // SureForms: REST submission; 'srfm_form_submission_success' comes before
            // the message or redirect. The same form may be on the page twice, so the
            // submitted copy is taken from the start event.
            var sureFormsSubmitted = {};
            document.addEventListener('srfm_form_submission_start', guardFormListener('SureForms', function (event) {
                var detail = event && event.detail ? event.detail : {};
                if (detail.form && detail.formId) {
                    sureFormsSubmitted[String(detail.formId).replace(/^srfm-form-/, '')] = detail.form;
                }
            }));
            document.addEventListener('srfm_form_submission_success', guardFormListener('SureForms', function (event) {
                var detail = event && event.detail ? event.detail : {},
                    elementId = detail.formId ? String(detail.formId) : '',
                    formId = elementId.replace(/^srfm-form-/, ''),
                    form = sureFormsSubmitted[formId] || (elementId ? document.getElementById(elementId) : null);
                if (!formId) {
                    return;
                }
                delete sureFormsSubmitted[formId];
                sendFormAction($(form), formId);
            }));

            // MetForm (Elementor widget and Form Builder): 'metform/after_submit' on the
            // wrapper after the REST call; the Elementor version sends it on failure too.
            $(document).on('metform/after_submit', guardFormListener('MetForm', function (event, payload) {
                var response = payload && payload.response ? payload.response : null,
                    $wrapper = $(event.target).closest('.mf-form-wrapper'),
                    formId = $wrapper.length ? String($wrapper.attr('data-form-id') || '') : '',
                    $form = $wrapper.find('form').first();
                if (!formId || !response || !(response.status == 1 || response.status === true || response.status === 'success' || response.status === 200 || response.success === true)) {
                    return;
                }
                sendFormAction($form.length ? $form : $wrapper, formId);
            }));

            // Kadence advanced forms: AJAX submission; 'kb-advanced-form-success' comes
            // before any redirect. The form submitted last is preferred, so a form placed
            // twice on the page resolves to the right copy.
            var kadenceLastForm = null;
            $(document).on('submit', 'form.kb-advanced-form', function () {
                kadenceLastForm = this;
            });
            document.body.addEventListener('kb-advanced-form-success', guardFormListener('Kadence Advanced Forms', function (event) {
                var uniqueId = event && event.detail && event.detail.uniqueId ? String(event.detail.uniqueId) : '',
                    lastMatches = kadenceLastForm && uniqueId
                        && $(kadenceLastForm).find('input[name="_kb_adv_form_id"]').val() === uniqueId,
                    form = lastMatches ? kadenceLastForm : (uniqueId ? document.getElementById('kb-adv-form-' + uniqueId) : null),
                    $form = $(form),
                    formId = $form.length ? String($form.find('input[name="_kb_adv_form_post_id"]').val() || '') : '';
                if (!formId && /^\d+-cpt-id$/.test(uniqueId)) {
                    formId = uniqueId.replace(/-cpt-id$/, '');
                }
                if (!formId) {
                    return;
                }
                kadenceLastForm = null;
                sendFormAction($form, formId);
            }));

            // MailPoet: no JS event. On AJAX success the form gets the class
            // 'mailpoet_form_successfully_send'; a redirect is read from the AJAX
            // response, which jQuery reports before the plugin navigates away.
            var mailPoetFire = guardFormListener('MailPoet', function (form) {
                var formId = String($(form).find('input[name="data[form_id]"]').val() || '');
                if (formId && !form.__pysMailPoetSent) {
                    form.__pysMailPoetSent = true;
                    sendFormAction($(form), formId);
                }
            });

            var mailPoetWatch = function (form) {
                if (form.__pysMailPoetWatched || typeof MutationObserver === 'undefined') {
                    return;
                }
                form.__pysMailPoetWatched = true;
                new MutationObserver(function () {
                    // The form editor preview sets the same class without subscribing.
                    if (form.classList.contains('mailpoet_form_successfully_send')
                        && !$(form).parent('.mailpoet_form').data('is-preview')) {
                        mailPoetFire(form);
                    }
                }).observe(form, { attributes: true, attributeFilter: ['class'] });
            };

            try {
                document.querySelectorAll('form.mailpoet_form').forEach(mailPoetWatch);
                if (typeof MutationObserver !== 'undefined' && (window.MailPoetForm || document.querySelector('form.mailpoet_form'))) {
                    // Forms added later (popups, slide-ins).
                    new MutationObserver(function (mutations) {
                        for (var i = 0; i < mutations.length; i++) {
                            var added = mutations[i].addedNodes;
                            for (var j = 0; j < added.length; j++) {
                                var node = added[j];
                                if (!node || node.nodeType !== 1) {
                                    continue;
                                }
                                if (node.matches && node.matches('form.mailpoet_form')) {
                                    mailPoetWatch(node);
                                } else if (node.firstElementChild) {
                                    node.querySelectorAll('form.mailpoet_form').forEach(mailPoetWatch);
                                }
                            }
                        }
                    }).observe(document.body, { childList: true, subtree: true });

                    $(document).on('ajaxSuccess', guardFormListener('MailPoet', function (event, xhr, settings, response) {
                        if (!response || !response.meta || !response.meta.redirect_url || typeof settings.data !== 'string'
                            || typeof URLSearchParams === 'undefined') {
                            return;
                        }
                        var data = new URLSearchParams(settings.data);
                        if (data.get('action') !== 'mailpoet' || data.get('endpoint') !== 'subscribers' || data.get('method') !== 'subscribe') {
                            return;
                        }
                        var $forms = $('form.mailpoet_form').filter(function () {
                            return $(this).find('input[name="data[form_id]"]').val() === data.get('data[form_id]');
                        });
                        var $sending = $forms.filter('.mailpoet_form_sending');
                        if ($forms.length) {
                            mailPoetFire(($sending.length ? $sending : $forms)[0]);
                        }
                    }));
                }
            } catch (e) {
                if (options.debug) {
                    console.warn('[PYS] MailPoet listener:', e);
                }
            }

        }


        // load pixel APIs
        Utils.loadPixels();
        // setup Enrich content
        if(Utils.isCheckoutPage()) {
            Utils.addCheckoutFields();
        }
    }

    $(document).ready(function () {
        if ( Utils.isBot() ) {
            if ( options.debug ) { console.log( '[PYS] bot user agent, tracking skipped' ); }
            return;
        }

        if ( options.dynamicDataUrl ) {
            fetch( options.dynamicDataUrl, {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { 'Accept': 'application/json' }
            } )
                .then( function(r) { return r.ok ? r.json() : Promise.reject(r.status); } )
                .then( function(dynamic) {
                    // An empty reply ([] for bots, and in Pro for user roles the
                    // plugin is disabled for) means "do not track this visitor".
                    // Going on would set options.cookie to undefined and throw in
                    // pysNormalInit().
                    if ( ! dynamic || ! dynamic.cookie ) {
                        options.dynamicDataApplied = true;
                        if ( options.debug ) console.warn( '[PYS] dynamic-options: tracking is disabled for this visitor.' );
                        return;
                    }

                    options.ajax_event         = dynamic.ajax_event;
                    options.cache_bypass       = dynamic.cache_bypass;
                    options.tracking_analytics = dynamic.tracking_analytics;
                    if ( dynamic.gdpr_dynamic && options.gdpr ) {
                        Object.assign( options.gdpr, dynamic.gdpr_dynamic );
                        if ( dynamic.gdpr_dynamic.analytics_storage_value !== null )
                            options.gdpr.analytics_storage.value = dynamic.gdpr_dynamic.analytics_storage_value;
                        if ( dynamic.gdpr_dynamic.ad_storage_value !== null )
                            options.gdpr.ad_storage.value = dynamic.gdpr_dynamic.ad_storage_value;
                        if ( dynamic.gdpr_dynamic.ad_user_data_value !== null )
                            options.gdpr.ad_user_data.value = dynamic.gdpr_dynamic.ad_user_data_value;
                        if ( dynamic.gdpr_dynamic.ad_personalization_value !== null )
                            options.gdpr.ad_personalization.value = dynamic.gdpr_dynamic.ad_personalization_value;
                    }
                    options.cookie = dynamic.cookie;

                    // Per-pixel user data (advanced matching) that was emptied out of
                    // the cached HTML. An inline value that still holds something wins:
                    // on pages we never strip (order received / EDD success) the HTML
                    // carries the order's own data, which beats the account-level data
                    // this endpoint can see.
                    if ( dynamic.pixels ) {
                        for ( var slug in dynamic.pixels ) {
                            if ( ! dynamic.pixels.hasOwnProperty( slug ) || ! options[ slug ] ) continue;
                            for ( var key in dynamic.pixels[ slug ] ) {
                                if ( ! dynamic.pixels[ slug ].hasOwnProperty( key ) ) continue;
                                var inline = options[ slug ][ key ];
                                if ( ! inline || Object.keys( inline ).length === 0 ) {
                                    options[ slug ][ key ] = dynamic.pixels[ slug ][ key ];
                                }
                            }
                        }
                    }

                    options.dynamicDataApplied = true;

                    if ( window.pys && window.pys.OpenAI
                        && typeof window.pys.OpenAI.refreshAdvancedMatching === 'function' ) {
                        window.pys.OpenAI.refreshAdvancedMatching();
                    }

                    pysNormalInit();
                } )
                .catch( function(err) {
                    if ( options.debug ) console.warn( '[PYS] dynamic-options fetch failed:', err );
                    options.dynamicDataApplied = true;
                    pysNormalInit();
                } );
        } else {
            pysNormalInit();
        }
    });

    /**
     * @param {jQuery} form_target
     * @param {string} formId
     * @param {boolean} [untilLoaded] Queue with the static events, so a pixel that
     *     is still loading (e.g. waiting for consent) sends it once it is ready.
     */
    var sendFormAction = function (form_target, formId, untilLoaded){
        var params = {
            form_id: formId,
            text: form_target.find('[type="submit"]').is('input') ? form_target.find('[type="submit"]').val() :
                form_target.find('.forminator-button-submit').text() != '' ? form_target.find('.forminator-button-submit').text() :
                    form_target.find('[type="submit"]').text()
        };
        if (!params.text && form_target.find('#srfm-submit-btn').length) {
            params.text = form_target.find('#srfm-submit-btn').text().trim();   // SureForms' submit button has no type attribute
        }

        if (options.dynamicEvents.hasOwnProperty("automatic_event_form")) {
            var pixels = Object.keys(options.dynamicEvents.automatic_event_form);
            for (var i = 0; i < pixels.length; i++) {
                var event = Utils.clone(options.dynamicEvents.automatic_event_form[pixels[i]]);
                if (pixels[i] !== "tiktok" && pixels[i] !== "reddit") {
                    Utils.copyProperties(params, event.params)
                    Utils.copyProperties(Utils.getRequestParams(), event.params);
                }
                if (untilLoaded) {
                    // Not sent yet (pixel still loading): the pixel's own static-event run sends it.
                    event.fired = !!getPixelBySlag(pixels[i]).fireEvent(event.name, event);
                    options.staticEvents = options.staticEvents || {};
                    options.staticEvents[pixels[i]] = options.staticEvents[pixels[i]] || {};
                    (options.staticEvents[pixels[i]][event.name] = options.staticEvents[pixels[i]][event.name] || []).push(event);
                } else if (pixels[i] === "tiktok" || pixels[i] === "reddit") {
                    getPixelBySlag(pixels[i]).fireEvent(event.name, event);
                } else {
                    getPixelBySlag(pixels[i]).onFormEvent(event);
                }
            }
        }
    }

}(jQuery, pysOptions);

function pys_generate_token() {
    return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c =>
        (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
    );
}

function getBundlePriceOnSingleProduct(data) {
    var items_sum = 0;
    jQuery(".bundle_form .bundled_product").each(function(index){
        var id = jQuery(this).find(".cart").data("bundled_item_id");
        var item_price = data.prices[id];
        var item_quantity = jQuery(this).find(".bundled_qty").val();
        if(!jQuery(this).hasClass("bundled_item_optional") ||
            jQuery(this).find(".bundled_product_optional_checkbox input").prop('checked')) {
            items_sum += item_price*item_quantity;
        }
    });
    return items_sum;
}
function getUrlParameter(sParam) {
    var sPageURL = window.location.search.substring(1),
        sURLVariables = sPageURL.split('&'),
        sParameterName,
        i;

    for (i = 0; i < sURLVariables.length; i++) {
        sParameterName = sURLVariables[i].split('=');

        if (sParameterName[0] === sParam) {
            // Twin of ServerEventHelper::getUrlParameter(). A parameter with
            // no '=' has no value; skip it rather than inventing one, so
            // ?fbclid&fbclid=REAL still finds the real one.
            if (sParameterName[1] === undefined) {
                continue;
            }
            try {
                return decodeURIComponent(sParameterName[1]);
            } catch (e) {
                // decodeURIComponent throws on a malformed escape ("%",
                // "%zz", "a%2"). Return the raw value instead of throwing,
                // matching PHP's urldecode(), which is lenient about it.
                return sParameterName[1];
            }
        }
    }
    return false;
};
function getCookieYesCategory(pixel) {
    // 047: the two PixelYourSite data sets have their own selectors on the CookieYes card.
    var gdpr = ( window.pysOptions && window.pysOptions.gdpr ) || {};
    if ( pixel === 'identity' ) {
        return gdpr.cookie_law_info_identity_category || 'advertisement';
    }
    if ( pixel === 'pys_cookies' ) {
        return gdpr.cookie_law_info_pys_cookies_category || 'necessary';
    }
    return ['analytics', 'ga', 'gtm'].indexOf(pixel) !== -1 ? 'analytics' : 'advertisement';
}
function getCookieYes(key) {
    const cookiesObj = document.cookie
        .split(";")
        .reduce((ac, cv) => {
            const [k, v] = cv.split("=");
            if (k && v) ac[k.trim()] = v;
            return ac;
        }, {});
    const consentCookie = cookiesObj["cookieyes-consent"] || cookiesObj["wt_consent"];
    if (!consentCookie) return undefined;
    const { [key]: value } = consentCookie
        .split(",")
        .reduce((obj, pair) => {
            const [k, v] = pair.split(":");
            if (k && v) obj[k] = v;
            return obj;
        }, {});
    return value;
}
function getRootDomain(useSubdomain = false) {
    const hostname = window.location.hostname; // Get the current hostname
    // Check if tldjs is defined before using it
    if (typeof tldjs === "undefined") {
        console.warn("tldjs is not defined");
        return hostname; // Return hostname as a fallback
    }

    const rootDomain = tldjs.getDomain(hostname); // Use tldjs to extract the root domain

    // Return the root domain with or without a leading dot based on useSubdomain
    return rootDomain ? (useSubdomain ? '.' + rootDomain : rootDomain) : hostname;
}