const ADMIN_BAR_HEIGHT = 32;

function pysTagTemplateSelection( tag, container ) {
    // here we are finding option element of tag and
    // if it has property 'locked' we will add class 'locked-tag'
    // to be able to style element in select
    var $option = jQuery( '.pys-tags-pysselect2 option[value="' + tag.id + '"]' );
    if ( $option.attr( 'locked' ) ) {
        jQuery( container ).addClass( 'locked-tag' );
        tag.locked = true;
    }
    return tag.text;
}

// Add variables to store the last selected event types
let _lastFacebookEventType = null;
let _lastPinterestEventType = null;
let _lastRedditEventType = null;
let _lastBingEventType = null;

jQuery(document).ready(function($) {
    function maskPassword(block) {
        const passwordInput = block.find(".passwordInput");
        const maskedInput = block.find(".maskedInput");

        if (passwordInput.length && maskedInput.length) {
            maskedInput.val('');
            maskedInput.attr("placeholder", "*".repeat(passwordInput.val().length));
        }
    }

    function updatePassword(maskedInput) {
        const block = maskedInput.closest(".password-block");
        const passwordInput = block.find(".passwordInput");

        let realValue = passwordInput.val().split("");
        let maskedValue = maskedInput.val();
        if (maskedValue.length > 0 && maskedValue.trim().length > 0) {
            passwordInput.val(maskedValue);
        }
        else {
            passwordInput.val(maskedValue.data('value'));
        }
    }
    $(".password-block").each(function() {
        maskPassword($(this));
    });
    $(".maskedInput").on("input", function() {
        updatePassword($(this));
    });
    function toggleVisibilityBasedOnValue( e ) {
        let targetElement = $( "#" + e.data( "target" ) );
        if ( e.val() === e.data( "value" ) ) {
            targetElement.slideDown( 400 );
            setTimeout( () => targetElement.removeClass( "form-control-hidden" ), 400 );
        } else {
            targetElement.slideUp( 400 );
            setTimeout( () => targetElement.addClass( "form-control-hidden" ), 400 );
        }
    }

    function toggleWooEventValueOption() {
        if ( $( 'input[name="pys[core][woo_event_value]"]:checked' ).val() === "price" ) {
            $( ".woo-event-value-option" ).slideUp( 400 );
        } else {
            $( ".woo-event-value-option" ).slideDown( 400 );
        }
    }

    // In "Facebook for WooCommerce extension content_id logic" mode the Facebook ID card
    // stays open — the WPML logic still applies — but the ID source, prefix, suffix and
    // "Treat variable products like simple products" give way to the extension's catalog,
    // which lists every variant as its own item. The radio only exists while the
    // extension is active.
    function toggleFacebookContentIdLogic() {
        var $checked = $( 'input[name="pys[facebook][woo_content_id_logic]"]:checked' );
        if ( !$checked.length ) {
            return;
        }
        if ( $checked.val() === 'default' ) {
            $( '.pys-fb-default-id-logic' ).slideDown( 400 );
            $( '.pys-fb-fbwoo-id-logic' ).slideUp( 400 );
        } else {
            $( '.pys-fb-default-id-logic' ).slideUp( 400 );
            $( '.pys-fb-fbwoo-id-logic' ).slideDown( 400 );
        }
    }

    function toggleCogSourceOption() {
        var val = $( 'input[name="pys[core][woo_cog_source]"]:checked' ).val();
        if ( val === "wc_cog" || val === "auto" ) {
            $( ".pys-cog-wc-options" ).slideDown( 400 );
        } else {
            $( ".pys-cog-wc-options" ).slideUp( 400 );
        }
        // Per-mode notes inside the WooCommerce block and the per-mode warnings.
        if ( val === "auto" ) {
            $( ".pys-cog-auto-only" ).slideDown( 400 );
            $( ".pys-cog-auto-warning" ).slideDown( 400 );
        } else {
            $( ".pys-cog-auto-only" ).slideUp( 400 );
            $( ".pys-cog-auto-warning" ).slideUp( 400 );
        }
        if ( val === "wc_cog" ) {
            $( ".pys-cog-wc-only" ).slideDown( 400 );
        } else {
            $( ".pys-cog-wc-only" ).slideUp( 400 );
        }
        if ( val === "pixel_cog" ) {
            $( ".pys-cog-pixel-warning" ).slideDown( 400 );
        } else {
            $( ".pys-cog-pixel-warning" ).slideUp( 400 );
        }
    }

    function toggleEDDEventValueOption() {
        if ( $( 'input[name="pys[core][edd_event_value]"]:checked' ).val() === "price" ) {
            $( ".edd-event-value-option" ).hide();
        } else {
            $( ".edd-event-value-option" ).show();
        }
    }

    function showRelevantEventTriggerPanel() {

        let triggerGroup = $( ".pys_triggers_wrapper .trigger_group" );
        $( ".event_triggers_panel" ).hide();

        if ( triggerGroup.length > 0 ) {
            $.each( triggerGroup, function ( index, trigger ) {
                trigger = $( trigger );

                let triggerGroupId = trigger.attr( "data-trigger_id" ),
                    eventType = $( "#pys_event_" + triggerGroupId + "_trigger_type" ).val(),
                    panelName = trigger.find( "." + eventType + "_panel" );

                $( panelName ).show();

                if ( eventType === "page_visit" ) {
                    trigger.find( ".url_filter_panel" ).hide();
                } else {
                    trigger.find( ".url_filter_panel" ).show();
                }

                let triggerPanel = $( panelName ),
                    triggerType = triggerPanel.data( "trigger_type" );

                if ( $( '.event_trigger:not([data-trigger_id="-1"])', triggerPanel ).length == 0 ) {
                    cloneAndInsertTrigger( triggerPanel, triggerType );
                }
            } )
        }
    }

    function cloneAndInsertTrigger( triggerPanel, triggerType ) {
        let triggers = $( ".event_trigger", triggerPanel ),
            clonedTrigger = $( triggers[ 0 ] ).clone( true ),
            triggerGroup = triggerPanel.closest( '.trigger_group' );

        if ( triggerGroup.length > 0 ) {
            let triggerId = triggerGroup.attr( "data-trigger_id" ),
                newTriggerTriggerId = parseInt( $( triggers[ triggers.length - 1 ] ).attr( "data-trigger_id" ) ) + 1,
                newTriggerName = "pys[event][triggers][" + triggerId + "][" + triggerType + "_triggers][" + newTriggerTriggerId + "]";

            clonedTrigger.attr( "data-trigger_id", newTriggerTriggerId );
            $( "select", clonedTrigger ).attr( "name", newTriggerName + "[rule]" );
            $( "input", clonedTrigger ).attr( "name", newTriggerName + "[value]" );
            clonedTrigger.css( "display", "block" );

            const $inputWrapperList = clonedTrigger.find( '.input-number-wrapper' );
            $inputWrapperList.each( function () {
                addInputNumberListener( $( this ) );
            } );

            clonedTrigger.insertBefore( $( ".insert-marker", triggerPanel ) );
        }
    }

    function toggleTriggerGroupHead( triggerHead, panel ) {
        if ( triggerHead.length > 0 ) {
            triggerHead.each( function () {
                $( this ).attr( 'class', 'trigger_group_head trigger_group_' + panel );
            } )
        }
    }

    function toggleEventDelay() {
        let triggerGroup = $( ".pys_triggers_wrapper .trigger_group" );

        if ( triggerGroup.length > 0 ) {
            $.each( triggerGroup, function ( index, trigger ) {
                trigger = $( trigger );
                let trigger_type = trigger.find( '.pys_event_trigger_type' ).val();

                if ( trigger_type === "page_visit" ) {
                    trigger.find( ".event-delay" ).css( "display", "flex" );
                } else {
                    trigger.find( ".event-delay" ).css( "display", "none" );
                }

                if ( trigger_type === "number_page_visit" ) {
                    trigger.find( ".trigger_number_page_visit" ).css( "display", "flex" );
                } else {
                    trigger.find( ".trigger_number_page_visit" ).css( "display", "none" );
                }
            } )
        }
    }

    function toggleFacebookPanel() {
        let event_facebook_enabled = $( "#pys_event_facebook_enabled" ),
            card = event_facebook_enabled.closest( '.card' ),
            configured = +card.attr( 'data-configured' ) === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            if ( event_facebook_enabled.is( ":checked" ) ) {
                $( "#facebook_panel" ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( "#facebook_panel" ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $( '.facebook-not-configured-error' ).show();
            $( "#facebook_panel" ).addClass( 'disabled' );
            event_facebook_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    function toggleFacebookCustomEventType() {
        if ( $( "#pys_event_facebook_event_type" ).val() === "CustomEvent" ) {
            $( ".facebook-custom-event-type" ).slideDown( 400 );
        } else {
            $( ".facebook-custom-event-type" ).slideUp( 400 );
        }
    }

    function toggleFacebookParamsPanel() {
        if ( $( "#pys_event_facebook_params_enabled" ).is( ":checked" ) ) {
            $( "#facebook_params_panel" ).show();
            updateFacebookParamsPanelClass( 0 );
        } else {
            $( "#facebook_params_panel" ).slideUp( 400 );
        }
    }

    function updateFacebookParamsPanelClass( delay = 200 ) {
        $( "#facebook_params_panel" ).slideUp( delay, function () {
            if ( $( "#pys_event_facebook_params_enabled" ).is( ":checked" ) ) {
                let eventType = $( "#pys_event_facebook_event_type" ).val();
                $( "#facebook_params_panel" ).removeClass().addClass( eventType );

                $( this ).slideDown( 400 );
            }
        } );
    }

    function toggleFacebookCustomCurrency() {
        if ( $( "#pys_event_facebook_params_currency" ).val() === "custom" ) {
            $( ".facebook-custom-currency" ).slideDown( 400 );
        } else {
            $( ".facebook-custom-currency" ).slideUp( 400 );
        }
    }

    function togglePinterestPanel() {
        let event_pinterest_enabled = $( "#pys_event_pinterest_enabled" ),
            card = event_pinterest_enabled.closest( '.card' ),
            configured = +card.attr('data-configured') === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            if ( event_pinterest_enabled.is( ":checked" ) ) {
                $( "#pinterest_panel" ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( "#pinterest_panel" ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $('.pinterest-not-configured-error').show();
            $( "#pinterest_panel" ).addClass( 'disabled' );
            event_pinterest_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    function togglePinterestCustomEventType() {
        if ( $( "#pys_event_pinterest_event_type" ).val() === "partner_defined" || $( "#pys_event_pinterest_event_type" ).val() === "custom" ) {
            $( ".pinterest-custom-event-type" ).find('input[id*="_custom_event_type"]').attr('required', 'required');
            $( ".pinterest-custom-event-type" ).slideDown( 400 );
        } else {
            $( ".pinterest-custom-event-type" ).find('input[id*="_custom_event_type"]').removeAttr('required');
            $( ".pinterest-custom-event-type" ).slideUp( 400 );
        }
    }

    function togglePinterestParamsPanel() {
        if ( $( "#pys_event_pinterest_params_enabled" ).is( ":checked" ) ) {
            $( "#pinterest_params_panel" ).slideDown( 400 );
        } else {
            $( "#pinterest_params_panel" ).slideUp( 400 );
        }
    }

    function updatePinterestParamsPanelClass() {
        var eventType = $( "#pys_event_pinterest_event_type" ).val();
        $( "#pinterest_params_panel" ).removeClass().addClass( eventType );
    }

    function togglePinterestCustomCurrency() {
        if ( $( "#pys_event_pinterest_params_currency" ).val() === "custom" ) {
            $( ".pinterest-custom-currency" ).css( "visibility", "visible" );
        } else {
            $( ".pinterest-custom-currency" ).css( "visibility", "hidden" );
        }
    }

    function updateFacebookEventParamsFrom() {
        let $select = $( '#pys_event_facebook_event_type' );
        if ( $select.length === 0 ) return;

        let currentEventType = $select.val();
        let $panel = $( '#facebook_params_panel' );
        let $custom = $( '.facebook-custom-event-type' );

        // If the event type hasn't changed AND the panel is not empty, just ensure the panel is visible and return
        if ( currentEventType === _lastFacebookEventType && $panel.children('.param-field-wrapper').length > 0 ) {
            if ( $( '#pys_event_facebook_params_enabled' ).is( ":checked" ) ) {
                $panel.slideDown( 400 );
            }
            return;
        }

        // Update the last selected event type
        _lastFacebookEventType = currentEventType;

        if ( currentEventType === 'CustomEvent' ) {
            $custom.find('input[id*="_custom_event_type"]').attr('required', 'required')
            $custom.slideDown( 400 );
            $panel.slideUp( 400, function () {
                // Save custom params before clearing
                let customParamsHtml = $( '.facebook-custom-param', $panel ).clone();
                let insertMarker = $( '.insert-marker', $panel ).clone();
                let addButton = $( '.mt-24:has(.add-facebook-parameter)', $panel ).clone();

                $( this ).html( '' );

                // Restore custom params
                customParamsHtml.each(function() {
                    $panel.append( $(this) );
                });
                $panel.append( insertMarker );
                $panel.append( addButton );
            } );
        } else {
            $custom.find('input[id*="_custom_event_type"]').removeAttr('required');
            $('.custom-event-type-error').remove();
            let fields = $select.find( ":selected" ).data( 'fields' );

            if ( fields.length === 0 || !$( '#pys_event_facebook_params_enabled' ).is( ":checked" ) ) {
                $panel.slideUp( 400, function () {
                    // Save custom params before clearing
                    let customParamsHtml = $( '.facebook-custom-param', $panel ).clone();
                    let insertMarker = $( '.insert-marker', $panel ).clone();
                    let addButton = $( '.mt-24:has(.add-facebook-parameter)', $panel ).clone();

                    $( this ).html( '' );

                    // Restore custom params
                    customParamsHtml.each(function() {
                        $panel.append( $(this) );
                    });
                    $panel.append( insertMarker );
                    $panel.append( addButton );
                } );
            } else {
                // Save custom params before clearing
                let customParamsHtml = $( '.facebook-custom-param', $panel ).clone();
                let insertMarker = $( '.insert-marker', $panel ).clone();
                let addButton = $( '.mt-24:has(.add-facebook-parameter)', $panel ).clone();

                $panel.html( '' )
                fields.forEach( function ( item ) {
                    $panel.append( renderField( item ) )
                } );

                // Restore custom params
                customParamsHtml.each(function() {
                    $panel.append( $(this) );
                });
                $panel.append( insertMarker );
                $panel.append( addButton );

                $panel.slideDown( 400 );
            }

            $custom.slideUp( 400 );
        }
    }

    function updateFacebookParamFormVisibility( new_form = false ) {
        if ( $( '#pys_event_facebook_params_enabled:checked' ).length > 0 ) {
            if ( new_form ) {
                updateFacebookEventParamsFrom();
            }
            $( '#facebook_params_panel' ).slideDown( 400 );
        } else {
            $( '#facebook_params_panel' ).slideUp( 400 );
        }
    }

    function updatePinterestEventParamsFrom() {
        let $select = $( '#pys_event_pinterest_event_type' );
        if ( $select.length === 0 ) return;

        let currentEventType = $select.val();
        let $panel = $( '#pinterest_params_panel' );
        let $custom = $( '.pinterest-custom-event-type' );

        // If the event type hasn't changed AND the panel is not empty, just ensure the panel is visible and return
        if ( currentEventType === _lastPinterestEventType && $panel.children('.param-field-wrapper').length > 0 ) {
            if ( $( '#pys_event_pinterest_params_enabled' ).is( ":checked" ) ) {
                $panel.slideDown( 400 );
            }
            return;
        }

        _lastPinterestEventType = currentEventType;

        if ( currentEventType === 'partner_defined' || currentEventType === 'custom' ) {
            $custom.find('input[id*="_custom_event_type"]').attr('required', 'required');
            $custom.slideDown( 400 );
        } else {
            $custom.find('input[id*="_custom_event_type"]').removeAttr('required');
            $('.custom-event-type-error').remove();
            $custom.slideUp( 400 );
        }

        let fields = $select.find( ":selected" ).data( 'fields' );

        if ( fields.length === 0 || !$( '#pys_event_pinterest_params_enabled' ).is( ":checked" ) ) {
            $panel.slideUp( 400, function () {
                // Save custom params before clearing
                let customParamsHtml = $( '.pinterest-custom-param', $panel ).clone();
                let insertMarker = $( '.insert-marker', $panel ).clone();
                let addButton = $( '.mt-24:has(.add-pinterest-parameter)', $panel ).clone();

                $( this ).html( '' );

                // Restore custom params
                customParamsHtml.each(function() {
                    $panel.append( $(this) );
                });
                $panel.append( insertMarker );
                $panel.append( addButton );
            } );
        } else {
            // Save custom params before clearing
            let customParamsHtml = $( '.pinterest-custom-param', $panel ).clone();
            let insertMarker = $( '.insert-marker', $panel ).clone();
            let addButton = $( '.mt-24:has(.add-pinterest-parameter)', $panel ).clone();

            $panel.html( '' )
            fields.forEach( function ( item ) {
                $panel.append( renderField( item ) )
            } );

            // Restore custom params
            customParamsHtml.each(function() {
                $panel.append( $(this) );
            });
            $panel.append( insertMarker );
            $panel.append( addButton );

            $panel.slideDown( 400 );
        }
    }

    function updatePinterestParamFormVisibility( new_form = false ) {
        if ( $( '#pys_event_pinterest_params_enabled:checked' ).length > 0 ) {
            if ( new_form ) {
                updatePinterestEventParamsFrom();
            }
            $( '#pinterest_params_panel' ).slideDown( 400 );
        } else {
            $( '#pinterest_params_panel' ).slideUp( 400 );
        }
    }

    function updateBingEventParamsFrom() {
        let $select = $( '#pys_event_bing_event_type' );
        if ( $select.length === 0 ) return;

        let currentEventType = $select.val();
        let $panel = $( '#bing_params_panel' );
        let $custom = $( '.bing-custom-event-type' );

        // If the event type hasn't changed AND the panel is not empty, just ensure the panel is visible and return
        if ( currentEventType === _lastBingEventType && $panel.children('.param-field-wrapper').length > 0 ) {
            if ( $( '#pys_event_bing_params_enabled' ).is( ":checked" ) ) {
                $panel.slideDown( 400 );
            }
            return;
        }

        _lastBingEventType = currentEventType;

        if ( currentEventType === 'Custom' ) {
            $custom.find('input[id*="_custom_event_type"]').attr('required', 'required');
            $custom.slideDown( 400 );
        } else {
            $custom.find('input[id*="_custom_event_type"]').removeAttr('required');
            $('.custom-event-type-error').remove();
            $custom.slideUp( 400 );
        }

        let fields = $select.find( ":selected" ).data( 'fields' );

        if ( fields.length === 0 || !$( '#pys_event_bing_params_enabled' ).is( ":checked" ) ) {
            $panel.slideUp( 400, function () {
                // Save custom params before clearing
                let customParamsHtml = $( '.bing-custom-param', $panel ).clone();
                let insertMarker = $( '.insert-marker', $panel ).clone();
                let addButton = $( '.mt-24:has(.add-bing-parameter)', $panel ).clone();
                $( this ).html( '' );

                // Restore custom params
                customParamsHtml.each(function() {
                    $panel.append( $(this) );
                });
                $panel.append( insertMarker );
                $panel.append( addButton );
                console.log( $panel );
            } );
        } else {
            // Save custom params before clearing
            let customParamsHtml = $( '.bing-custom-param', $panel ).clone();
            let insertMarker = $( '.insert-marker', $panel ).clone();
            let addButton = $( '.mt-24:has(.add-bing-parameter)', $panel ).clone();

            $panel.html( '' )
            fields.forEach( function ( item ) {
                $panel.append( renderField( item ) )
            } );

            // Restore custom params
            customParamsHtml.each(function() {
                $panel.append( $(this) );
            });
            $panel.append( insertMarker );
            $panel.append( addButton );

            $panel.slideDown( 400 );
        }
    }

    function updateBingParamFormVisibility( new_form = false ) {
        if ( $( '#pys_event_bing_params_enabled:checked' ).length > 0 ) {
            if ( new_form ) {
                updateBingEventParamsFrom();
            }
            $( '#bing_params_panel' ).slideDown( 400 );
        } else {
            $( '#bing_params_panel' ).slideUp( 400 );
        }
    }

    /**
     * Toggle Reddit pixel panel
     */
    function toggleRedditPanel() {
        let event_reddit_enabled = $( "#pys_event_reddit_enabled" ),
            card = event_reddit_enabled.closest( '.card' ),
            configured = +card.attr( 'data-configured' ) === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            if ( event_reddit_enabled.is( ":checked" ) ) {
                $( "#reddit_panel" ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( "#reddit_panel" ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $( '.reddit-not-configured-error' ).show();
            $( "#reddit_panel" ).addClass( 'disabled' );
            event_reddit_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    function toggleRedditCustomEventType() {
        if ( $( "#pys_event_reddit_event_type" ).val() === "Custom" ) {
            $( ".reddit-custom-event-type" ).find('input[id*="_custom_event_type"]').attr('required', 'required');
            $( ".reddit-custom-event-type" ).slideDown( 400 );
        } else {
            $( ".reddit-custom-event-type" ).find('input[id*="_custom_event_type"]').removeAttr('required');
            $('.custom-event-type-error').remove();
            $( ".reddit-custom-event-type" ).slideUp( 400 );
        }
    }

    function toggleRedditParamsPanel( new_form = false ) {
        if ( $( '#pys_event_reddit_params_enabled:checked' ).length > 0 ) {
            if ( new_form ) {
                updateRedditEventParamsFrom();
            }
            $( '#reddit_params_panel' ).slideDown( 400 );
        } else {
            $( '#reddit_params_panel' ).slideUp( 400 );
        }
    }

    toggleRedditPanel();
    toggleRedditCustomEventType();
    toggleRedditParamsPanel();

    $( "#pys_event_reddit_enabled" ).on( 'click', function () {
        toggleRedditPanel();
    } );

    $( "#pys_event_reddit_event_type" ).on( 'change', function () {
        updateRedditEventParamsFrom();
    } );

    $( "#pys_event_reddit_params_enabled" ).on( 'click', function () {
        toggleRedditParamsPanel( true );
    } );

    function updateRedditEventParamsFrom() {
        let $select = $( '#pys_event_reddit_event_type' );
        if ( $select.length === 0 ) {
            return;
        }

        let currentEventType = $select.val();
        let $panel = $( '#reddit_params_panel' );
        let $custom = $( '.reddit-custom-event-type' );

        // If the event type hasn't changed AND the panel is not empty, just ensure the panel is visible and return
        if ( currentEventType === _lastRedditEventType && $panel.children('.param-field-wrapper').length > 0 ) {
            if ( $( '#pys_event_reddit_params_enabled' ).is( ":checked" ) ) {
                $panel.slideDown( 400 );
            }
            return;
        }

        _lastRedditEventType = currentEventType;

        if ( currentEventType === 'Custom' ) {
            $custom.find('input[id*="_custom_event_type"]').attr('required', 'required');
            $custom.slideDown( 400 );
        } else {
            $custom.find('input[id*="_custom_event_type"]').removeAttr('required');
            $custom.slideUp( 400 );
        }

        let fields = $select.find( ":selected" ).data( 'fields' );

        if ( fields.length === 0 || !$( '#pys_event_reddit_params_enabled' ).is( ":checked" ) ) {
            $panel.slideUp( 400, function () {
                $( this ).html( '' );
            } );
        } else {
            $panel.html( '' )
            fields.forEach( function ( item ) {
                $panel.append( renderField( item ) )
            } );

            $panel.slideDown( 400 );
        }
    }

    function toggleGoogleAnalyticsPanel() {
        if ( $( "#pys_event_ga_enabled" ).is( ":checked" ) ) {
            $( "#analytics_panel" ).show();
        } else {
            $( "#analytics_panel" ).hide();
        }
    }

    function toggleGoogleAdsPanel() {
        if ( $( "#pys_event_google_ads_enabled" ).is( ":checked" ) ) {
            $( "#google_ads_panel" ).show();
        } else {
            $( "#google_ads_panel" ).hide();
        }
    }

    function toggleGoogleAdsCustomEventAction() {
        if ( $( "#pys_event_google_ads_event_action" ).val() === "_custom" ) {
            $( "#pys_event_google_ads_custom_event_action" ).find('input[id*="_custom_event_action"]').attr('required', 'required');
            $( "#pys_event_google_ads_custom_event_action" ).css( "visibility", "visible" );
        } else {
            $( "#pys_event_google_ads_custom_event_action" ).find('input[id*="_custom_event_action"]').removeAttr('required');
            $('.custom-event-type-error').remove();
            $( "#pys_event_google_ads_custom_event_action" ).css( "visibility", "hidden" );
        }
    }

    function toggleBingPanel() {
        let event_bing_enabled = $( "#pys_event_bing_enabled" ),
            card = event_bing_enabled.closest( '.card' ),
            configured = +card.attr('data-configured') === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            if ( event_bing_enabled.is( ":checked" ) ) {
                $( "#bing_panel" ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( "#bing_panel" ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $('.bing-not-configured-error').show();
            $( "#bing_panel" ).addClass( 'disabled' );
            event_bing_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    function cloneEventCondition() {
        let cloned = $( '#pys_add_event_condition .condition_group' ).clone( true ),
            conditionWrapper = $( '.pys_conditions_wrapper' ),
            conditionGroup = $( '.pys_conditions_wrapper .condition_group' ),
            conditionId = 0;

        if ( conditionGroup.length > 0 ) {
            conditionId = parseInt( $( conditionGroup[ conditionGroup.length - 1 ] ).attr( "data-condition_id" ) ) + 1;
        }
        $( '.pys_event_condition_type', cloned ).attr( {
            name: 'pys[event][conditions][' + conditionId + '][condition_type]',
            id: 'pys_event_' + conditionId + '_condition_type',
            value: 'url_filters'
        } );


        cloned.attr( 'data-condition_id', conditionId );
        cloned.css( 'display', 'block' );

        conditionWrapper.append( cloned );
        $( '.pys_event_condition_type', cloned ).trigger( 'change' );
    }

    function checkConditionTypeAvailability( group, triggerPanel ) {
        let panelAvailability = group.find( '.' + triggerPanel + '_panel' );
        group.find( '.event_conditions_panel' ).hide();
        if ( panelAvailability.length === 0 ) {
            let clonedCondition = $( '#pys_add_event_condition .' + triggerPanel + '_panel' ).clone( true ),
            conditionId = group.attr( "data-condition_id" );
            switch ( triggerPanel ) {
                case 'url_filters':
                case 'url_parameters':
                case 'landing_page':
                case 'source':
                    $( 'select', clonedCondition ).attr( {
                        name: 'pys[event][conditions][' + conditionId + '][' + triggerPanel + '][condition_rule]',
                        id: 'pys_event_' + conditionId + '_'+ triggerPanel + '_condition_rule'
                    } );
                    $( 'input[type="text"]', clonedCondition ).attr( {
                        name: 'pys[event][conditions][' + conditionId + '][' + triggerPanel + '][condition_value]',
                        id: 'pys_event_' + conditionId + '_'+ triggerPanel + '_condition_value'
                    } );
                    break;
                case 'device' :

                    $( 'input[type="radio"]', clonedCondition ).each(function(index) {
                        const newId = 'pys_event_' + conditionId + '_device_' + index;
                        const newName = 'pys[event][conditions][' + conditionId + '][device]';
                        $(this).attr({
                            id: newId,
                            name: newName
                        });
                        $(this).next('.radio-checkbox-label').attr('for', newId);
                    });
                    break;
                case 'user_role':
                    $( 'select', clonedCondition ).attr( {
                        name: 'pys[event][conditions][' + conditionId + '][user_role][]',
                        id: 'pys_event_' + conditionId + '_user_role'
                    } );
                    $( 'input[type="hidden"]', clonedCondition ).attr( {
                        name: 'pys[event][conditions][' + conditionId + '][user_role][]',
                    } );
                    break;
            }

            clonedCondition.show();
            let inserted = group.append(clonedCondition);
            $( '.pys-role-pysselect2', inserted ).each( function ( index, item ) {
                $(this).pysselect2()
            });
        } else {
            panelAvailability.show();
        }
    }

    function checkTriggerTypeAvailability( group, triggerPanel ) {
        let panelAvailability = group.find( '.' + triggerPanel + '_panel' );

        if ( panelAvailability.length === 0 ) {

            let panelNames;
            if ( triggerPanel === 'number_page_visit' ) {
                panelNames = [ triggerPanel + '_url', triggerPanel + '_conditional' ];
            } else {
                panelNames = [ triggerPanel ];
            }

            panelNames.forEach( function ( panel ) {
                let clonedTrigger = $( '#pys_add_event_trigger .' + panel + '_panel' ).clone( true ),
                    triggerId = group.attr( "data-trigger_id" );
                switch ( panel ) {
                    case 'post_type':
                        $( '.trigger_post_type select', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][post_type_value]',
                            id: 'pys_event_' + triggerId + '_post_type_value'
                        } );
                        break;

                    case 'number_page_visit_conditional':
                        $( '.conditional_number_visit select', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][conditional_number_visit]',
                            id: 'pys_event_' + triggerId + '_conditional_number_visit'
                        } );

                        $( '.number_visit input', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][number_visit]',
                            id: 'pys_event_' + triggerId + '_number_visit'
                        } );
                        break;
                    case 'video_view':
                        $( '.pys_event_video_view_data', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][video_view_data]',
                        } );

                        $( '.pys_video_view_urls_event', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][video_view_urls][]',
                            id: 'pys_event_' + triggerId + '_video_view_urls'
                        } ).addClass( 'pys-tags-pysselect2' );

                        $( '.pys_video_view_triggers_event', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][video_view_triggers][]',
                            id: 'pys_event_' + triggerId + '_video_view_triggers'
                        } ).addClass( 'pys-pysselect2' );

                        $( '.pys_video_view_play_trigger', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][video_view_play_trigger]',
                            id: 'pys_event_' + triggerId + '_video_view_play_trigger'
                        } );

                        let disableWatchVideo = $( '.switcher_event_disable_watch_video', clonedTrigger );

                        disableWatchVideo.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][video_view_disable_watch_video]',
                        } );

                        disableWatchVideo.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][video_view_disable_watch_video]',
                            id: 'pys_event_' + triggerId + '_disable_watch_video'
                        } );

                        disableWatchVideo.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_disable_watch_video'
                        } );

                        break;
                    case 'elementor_form':
                        $( '.pys_event_elementor_form_data', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][elementor_form_data]',
                        } );

                        $( '.pys_elementor_form_urls_event', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][elementor_form_urls][]',
                            id: 'pys_event_' + triggerId + '_elementor_form_urls'
                        } ).addClass( 'pys-tags-pysselect2' );

                        $( '.pys_elementor_form_triggers_event', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][elementor_form][forms][]',
                            id: 'pys_event_' + triggerId + '_elementor_form_triggers'
                        } ).addClass( 'pys-pysselect2' );

                        let disableElementorForm = $( '.switcher_event_disabled_form_action', clonedTrigger );

                        disableElementorForm.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][' + panel + '][disabled_form_action]',
                        } );

                        disableElementorForm.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][' + panel + '][disabled_form_action]',
                            id: 'pys_event_' + triggerId + '_' + panel + '_disabled_form_action'
                        } );

                        disableElementorForm.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_' + panel + '_disabled_form_action'
                        } );

                        break;
                    case 'email_link':

                        $( 'select.pys_email_link_triggers', clonedTrigger ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][email_link_triggers]',
                            id: 'pys_event_' + triggerId + '_email_link_triggers'
                        } );

                        let disableEmailLink = $( '.switcher_event_email_link_event', clonedTrigger );

                        disableEmailLink.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][email_link_disable_email_event]',
                        } );

                        disableEmailLink.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][email_link_disable_email_event]',
                            id: 'pys_event_' + triggerId + '_email_link_disable_email_event'
                        } );

                        disableEmailLink.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_email_link_disable_email_event'
                        } );

                        break;
                    case 'purchase':
                        let transactionOnly = $( '.switcher_event_transaction_only_action', clonedTrigger );
                        transactionOnly.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][purchase_transaction_only]',
                        } );
                        transactionOnly.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][purchase_transaction_only]',
                            id: 'pys_event_' + triggerId + '_purchase_transaction_only'
                        } );
                        transactionOnly.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_purchase_transaction_only'
                        } );

                        let transactionID = $( '.switcher_event_track_transaction_ID', clonedTrigger );
                        transactionID.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][track_transaction_ID]',
                        } );
                        transactionID.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][track_transaction_ID]',
                            id: 'pys_event_' + triggerId + '_track_transaction_ID'
                        } );
                        transactionID.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_track_transaction_ID'
                        } )

                    case 'add_to_cart':
                    case 'purchase':
                        let trackValueAndCurrency = $( '.switcher_event_track_value_and_currency', clonedTrigger );
                        trackValueAndCurrency.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][track_value_and_currency]',
                        } );
                        trackValueAndCurrency.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][track_value_and_currency]',
                            id: 'pys_event_' + triggerId + '_track_value_and_currency'
                        } );
                        trackValueAndCurrency.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_track_value_and_currency'
                        } );
                        break;
                    case 'CF7':
                    case 'fluentform':
                    case 'formidable':
                    case 'forminator':
                    case 'gravity':
                    case 'ninjaform':
                    case 'wpforms':
                    case 'wsform':

                        let form = $( '.select_event_trigger_form_wrapper .trigger_form_select', clonedTrigger ),
                            disableEventWrapper = $( '.switcher_event_form_disable_event', clonedTrigger );

                        form.attr( {
                            name: 'pys[event][triggers][' + triggerId + '][' + panel + '][forms][]',
                            id: 'pys_event_' + triggerId + '_' + panel
                        } );

                        form.addClass( 'pys-pysselect2' );

                        disableEventWrapper.find( 'input[type="hidden"]' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][' + panel + '][disabled_form_action]',
                        } );

                        disableEventWrapper.find( 'input.custom-switch-input' ).attr( {
                            name: 'pys[event][triggers][' + triggerId + '][' + panel + '][disabled_form_action]',
                            id: 'pys_event_' + triggerId + '_' + panel + '_disabled_form_action'
                        } );

                        disableEventWrapper.find( 'label.custom-switch-btn' ).attr( {
                            for: 'pys_event_' + triggerId + '_' + panel + '_disabled_form_action'
                        } );

                        break;
                }

                clonedTrigger.css( "display", "block" );
                let inserted = clonedTrigger.insertBefore( group.find( '.insert-marker-trigger.' + panel + '_marker' ) );

                $( '.pys-tags-pysselect2', inserted ).each( function () {
                    if ( !$( this ).data( 'select2' ) ) {
                        $( this ).pysselect2( {
                            tags: true,
                            tokenSeparators: [ ",", " " ],
                            templateSelection: pysTagTemplateSelection
                        } )
                    }
                } )

                $( 'select.pys-pysselect2', inserted ).each( function () {
                    if ( !$( this ).data( 'select2' ) ) {
                        $( this ).pysselect2( {
                            placeholder: $( this ).data( "placeholder" ),
                        } );
                    }
                } );

                const $inputWrapperList = clonedTrigger.find( '.input-number-wrapper');
                $inputWrapperList.each( function () {
                    addInputNumberListener( $( this ) );
                } );
            } );
        }
    }

    // Initialize popovers
    $( () => {
        tippy('[data-toggle="pys-popover"]', {
            allowHTML: true,
            animation: 'fade',
            trigger: 'click',
            appendTo: document.querySelector('#pys'),
            maxWidth: 320,
            content(reference) {
                const id = reference.getAttribute('data-popover_id');
                return $( "#pys-" + id ).html();
            },
            interactive: true
        } );

        tippy('.copy-icon', {
            content(reference) {
                const id = reference.getAttribute('data-popover_id');
                return $( "#pys-" + id ).html();
            },
            appendTo: document.querySelector('#pys'),
            maxWidth: 320,
            trigger: 'click',
            placement: 'bottom',
            animation: 'fade',
            onShow(instance) {
                setTimeout(() => {
                    instance.hide();
                }, 3000);
            }
        });

    } );

    // Initialize pysselect2 for select elements
    $( ".pys-pysselect2" ).each( function () {
        $( this ).pysselect2( {
            placeholder: $( this ).data( "placeholder" )
        } );
    } );

    // scoped permission fields stay within the roles holding general access
    const adminPermissionsField = $( "#pys_core_admin_permissions" );
    const scopedPermissionsFields = $( "#pys_core_woo_edd_reports_permissions, #pys_core_woo_edd_export_permissions" );

    if ( adminPermissionsField.length && scopedPermissionsFields.length ) {
        adminPermissionsField.on( "change", function () {
            const allowedRoles = ( $( this ).val() || [] ).concat( "administrator" );

            scopedPermissionsFields.each( function () {
                const scopedField = $( this );

                scopedField.find( "option" ).each( function () {
                    const option = $( this );
                    const isAllowed = allowedRoles.indexOf( this.value ) !== -1;
                    const cachedData = option.data( "data" );

                    option.prop( "disabled", ! isAllowed );

                    // select2 builds option data once and reuses it afterwards
                    if ( cachedData ) {
                        cachedData.disabled = ! isAllowed;
                    }
                } );

                const keptRoles = ( scopedField.val() || [] ).filter( function ( role ) {
                    return allowedRoles.indexOf( role ) !== -1;
                } );

                scopedField.val( keptRoles ).trigger( "change" );
            } );
        } );
    }

    $( ".pys-tags-pysselect2" ).pysselect2( {
        tags: true,
        tokenSeparators: [ ",", " " ],
        templateSelection: pysTagTemplateSelection
    } ).on( 'pysselect2:unselecting', function ( e ) {
        if ( $( e.params.args.data.element ).attr( 'locked' ) ) {
            e.preventDefault();
        }
    } );

    // Controls visibility based on select elements' values
    $( "select.controls-visibility" ).on( "change", function ( e ) {
        toggleVisibilityBasedOnValue( $( this ) );
    } ).each( function ( index, element ) {
        toggleVisibilityBasedOnValue( $( element ) );
    } );

    // Collapse card functionality
    $( ".card-collapse, .card-header-label .general-property-svg" ).on( 'click', function () {
        let cardBody = $( this ).closest( ".card, .card-video" ).children( ".card-body" ),
            cardHeader = $( this ).closest( ".card-header, .card-video-header" );

        if ( cardHeader.length > 0 ) {
            cardHeader.toggleClass( "header-opened" );
        }

        cardBody.slideToggle( 400 );
    } );

    // Toggle visibility based on custom switch inputs
    $( ".collapse-control .custom-switch-input" ).on( 'change', function () {
        let $this = $( this ),
            targetElement = $( "." + $this.data( "target" ) );
        if ( targetElement.length > 0 ) {
            if ( $this.prop( "checked" ) ) {
                targetElement.slideDown( 400 );
            } else {
                targetElement.slideUp( 400 );
            }
        }
    } ).trigger( "change" );

    toggleWooEventValueOption();
    $( 'input[name="pys[core][woo_event_value]"]' ).on( 'change', function () {
        toggleWooEventValueOption();
    } );

    toggleEDDEventValueOption();
    $( 'input[name="pys[core][edd_event_value]"]' ).on( 'change', function () {
        toggleEDDEventValueOption();
    } );

    toggleCogSourceOption();
    $( 'input[name="pys[core][woo_cog_source]"]' ).on( 'change', function () {
        toggleCogSourceOption();
    } );

    $( 'input[name="pys[facebook][woo_content_id_logic]"]' ).on( 'change', toggleFacebookContentIdLogic );

    //toggle all events
    $( "#pys_select_all_events" ).on( 'change', function () {
        if ( $( this ).prop( "checked" ) ) {
            $( ".pys-select-event" ).prop( "checked", "checked" );
        } else {
            $( ".pys-select-event" ).prop( "checked", false );
        }

        checkEventsState();
    } );

    $( ".pys-select-event" ).on( 'change', function () {
       checkEventsState();
    })

    function checkEventsState() {
        let allEvents = $( ".pys-select-event" );
        if ( allEvents.filter( ":checked" ).length > 0 ) {
            $( ".buttons-action-events" ).addClass( 'checked' );
        } else {
            $( ".buttons-action-events" ).removeClass( 'checked' );
        }
    }

    toggleEventDelay();
    showRelevantEventTriggerPanel();
    $( ".pys_event_trigger_type" ).on( 'change', function () {
        let triggerGroup = $( this ).closest( '.trigger_group' ),
            triggerHead = $( this ).closest( '.trigger_group_head' ),
            panel = $( this ).val();

        checkTriggerTypeAvailability( triggerGroup, panel )
        toggleEventDelay();
        showRelevantEventTriggerPanel();
        toggleTriggerGroupHead( triggerHead, panel );
    } );

    $('.pys_conditions_wrapper .pys-role-pysselect2').each( function ( index, value ) {
        $(this).pysselect2();
    } );
    $( ".pys_event_condition_type" ).on( 'change', function () {
        let conditionGroup = $( this ).closest( '.condition_group' ),
            panel = $( this ).val();
        console.log( panel );
        checkConditionTypeAvailability( conditionGroup, panel );
    } );

    $( document ).on( 'click', '.add-event-trigger', function () {
        let triggerPanel = $( this ).closest( ".event_triggers_panel" ),
            triggerType = triggerPanel.data( "trigger_type" );
        cloneAndInsertTrigger( triggerPanel, triggerType );
    } );

    $( document ).on( 'click', '.add-url-filter', function () {
        cloneAndInsertTrigger( $( this ).closest( ".event_triggers_panel" ), "url_filter" );
    } );

    $( document ).on( 'click', '.button-remove-row', function ( e ) {
        $( this ).closest( ".event_trigger, .facebook-custom-param, .pinterest-custom-param, .ga-ads-custom-param, .bing-custom-param, .reddit-custom-param" ).remove();
    } );

    // Initialize _lastFacebookEventType after initial setup

    if ( $( '#pys_event_facebook_event_type' ).length > 0 ) {
        if ( $( '#pys_event_facebook_event_type' ).val() === 'CustomEvent' ) {
            $( '.facebook-custom-event-type' ).find('input[id*="_custom_event_type"]').attr('required', 'required')
            $( '.facebook-custom-event-type' ).css( 'display', 'block' )
        } else {
            $( '.facebook-custom-event-type' ).css( 'display', 'none' )
        }
        _lastFacebookEventType = $( '#pys_event_facebook_event_type' ).val();
    }
    toggleFacebookPanel();
    toggleFacebookCustomEventType();
    toggleFacebookParamsPanel();
    updateFacebookParamsPanelClass();
    toggleFacebookCustomCurrency();
    $( "#pys_event_facebook_enabled" ).on( 'click', function () {
        toggleFacebookPanel();
    } );
    $( "#pys_event_facebook_event_type" ).on( 'change', function () {
        updateFacebookEventParamsFrom();
    } );
    $( "#pys_event_facebook_params_enabled" ).on( 'click', function () {
        updateFacebookParamFormVisibility( true );
    } );
    $( "#pys_event_facebook_params_currency" ).on( 'change', function () {
        toggleFacebookCustomCurrency();
    } );
    $( document ).on( 'click', '.add-facebook-parameter', function () {
        var facebookParamsPanel = $( "#facebook_params_panel" ),
            customParams = $( ".facebook-custom-param", facebookParamsPanel ),
            clonedParam = $( customParams[ 0 ] ).clone( true ),
            newParamId = $( customParams[ customParams.length - 1 ] ).data( "param_id" ) + 1,
            newParamName = "pys[event][facebook_custom_params][" + newParamId + "]";

        clonedParam.data( "param_id", newParamId );
        $( "input.custom-param-name", clonedParam ).attr( "name", newParamName + "[name]" );
        $( "input.custom-param-value", clonedParam ).attr( "name", newParamName + "[value]" );
        clonedParam.css( "display", "flex" );
        clonedParam.insertBefore( $( ".insert-marker", facebookParamsPanel ) );
    } );

    // Initialize _lastPinterestEventType after initial setup
    if ( $( '#pys_event_pinterest_event_type' ).length > 0 ) {
        if ( $( '#pys_event_pinterest_event_type' ).val() === 'partner_defined' || $( '#pys_event_pinterest_event_type' ).val() === 'custom' ) {
            $( '.pinterest-custom-event-type' ).find('input[id*="_custom_event_type"]').attr('required', 'required')
            $( '.pinterest-custom-event-type' ).css( 'display', 'block' )
        } else {
            $( '.pinterest-custom-event-type' ).css( 'display', 'none' )
        }
        _lastPinterestEventType = $( '#pys_event_pinterest_event_type' ).val();
    }
    togglePinterestPanel();
    togglePinterestCustomEventType();
    togglePinterestParamsPanel();
    updatePinterestParamsPanelClass();
    togglePinterestCustomCurrency();
    $( "#pys_event_pinterest_enabled" ).on( 'click', function () {
        togglePinterestPanel();
    } );
    $( "#pys_event_pinterest_event_type" ).on( 'change', function () {
        updatePinterestEventParamsFrom();
    } );
    $( "#pys_event_pinterest_params_enabled" ).on( 'click', function () {
        updatePinterestParamFormVisibility( true );
    } );
    $( "#pys_event_pinterest_params_currency" ).on( 'change', function () {
        togglePinterestCustomCurrency();
    } );
    $( document ).on( 'click', '.add-pinterest-parameter', function () {
        var pinterestParamsPanel = $( "#pinterest_params_panel" ),
            customParams = $( ".pinterest-custom-param", pinterestParamsPanel ),
            clonedParam = $( customParams[ 0 ] ).clone( true ),
            newParamId = $( customParams[ customParams.length - 1 ] ).data( "param_id" ) + 1,
            newParamName = "pys[event][pinterest_custom_params][" + newParamId + "]";

        clonedParam.data( "param_id", newParamId );
        $( "input.custom-param-name", clonedParam ).attr( "name", newParamName + "[name]" );
        $( "input.custom-param-value", clonedParam ).attr( "name", newParamName + "[value]" );
        clonedParam.css( "display", "flex" );
        clonedParam.insertBefore( $( ".insert-marker", pinterestParamsPanel ) );
    } );

    toggleGoogleAnalyticsPanel();
    $( "#pys_event_ga_enabled" ).on( 'click', function () {
        toggleGoogleAnalyticsPanel();
    } );

    toggleGoogleAdsPanel();
    toggleGoogleAdsCustomEventAction();
    $( "#pys_event_google_ads_enabled" ).on( 'click', function () {
        toggleGoogleAdsPanel();
    } );
    $( "#pys_event_google_ads_event_action" ).on( 'change', function () {
        toggleGoogleAdsCustomEventAction();
    } );
    $( document ).on( 'click', '.add-google_ads-parameter', function () {
        var googleAdsParamsPanel = $( "#google_ads_params_panel" ),
            customParams = $( ".google_ads-custom-param", googleAdsParamsPanel ),
            clonedParam = $( customParams[ 0 ] ).clone( true ),
            newParamId = $( customParams[ customParams.length - 1 ] ).data( "param_id" ) + 1,
            newParamName = "pys[event][google_ads_custom_params][" + newParamId + "]";

        clonedParam.data( "param_id", newParamId );
        $( "input.custom-param-name", clonedParam ).attr( "name", newParamName + "[name]" );
        $( "input.custom-param-value", clonedParam ).attr( "name", newParamName + "[value]" );
        clonedParam.css( "display", "flex" );
        clonedParam.insertBefore( $( ".insert-marker", googleAdsParamsPanel ) );
    } );

    // Initialize _lastBingEventType after initial setup
    if ( $( '#pys_event_bing_event_type' ).length > 0 ) {
        if ( $( '#pys_event_bing_event_type' ).val() === 'Custom' ) {
            $( '.bing-custom-event-type' ).find('input[id*="_custom_event_type"]').attr('required', 'required')
            $( '.bing-custom-event-type' ).css( 'display', 'block' )
        } else {
            $( '.bing-custom-event-type' ).find('input[id*="_custom_event_type"]').removeAttr('required')
            $( '.bing-custom-event-type' ).css( 'display', 'none' )
        }
        _lastBingEventType = $( '#pys_event_bing_event_type' ).val();
    }
    toggleBingPanel();
    $( "#pys_event_bing_enabled" ).on( 'click', function () {
        toggleBingPanel();
    } );
    $( "#pys_event_bing_event_type" ).on( 'change', function () {
        updateBingEventParamsFrom();
    } );
    $( "#pys_event_bing_params_enabled" ).on( 'click', function () {
        updateBingParamFormVisibility( true );
    } );
    $( document ).on( 'click', '.add-bing-parameter', function () {
        var bingParamsPanel = $( "#bing_params_panel" ),
            customParams = $( ".bing-custom-param", bingParamsPanel ),
            clonedParam = $( customParams[ 0 ] ).clone( true ),
            newParamId = $( customParams[ customParams.length - 1 ] ).data( "param_id" ) + 1,
            newParamName = "pys[event][bing_custom_params][" + newParamId + "]";

        clonedParam.data( "param_id", newParamId );
        $( "input.custom-param-name", clonedParam ).attr( "name", newParamName + "[name]" );
        $( "input.custom-param-value", clonedParam ).attr( "name", newParamName + "[value]" );
        clonedParam.css( "display", "flex" );
        clonedParam.insertBefore( $( ".insert-marker", bingParamsPanel ) );
    } );

    // Initialize _lastRedditEventType after initial setup
    if ( $( '#pys_event_reddit_event_type' ).length > 0 ) {
        _lastRedditEventType = $( '#pys_event_reddit_event_type' ).val();
    }
    toggleRedditPanel();
    toggleRedditCustomEventType();
    $( "#pys_event_reddit_enabled" ).on( 'click', function () {
        toggleRedditPanel();
    } );
    $( "#pys_event_reddit_event_type" ).on( 'change', function () {
        updateRedditEventParamsFrom();
    } );
    $( "#pys_event_reddit_params_enabled" ).on( 'click', function () {
        if ( $( this ).is( ":checked" ) ) {
            updateRedditEventParamsFrom();
        } else {
            $( "#reddit_params_panel" ).slideUp( 400 );
        }
    } );
    $( document ).on( 'click', '.add-reddit-parameter', function () {
        var redditParamsPanel = $( "#reddit_params_panel" ),
            customParams = $( ".reddit-custom-param", redditParamsPanel ),
            clonedParam = $( customParams[ 0 ] ).clone( true ),
            newParamId = $( customParams[ customParams.length - 1 ] ).data( "param_id" ) + 1,
            newParamName = "pys[event][reddit_custom_params][" + newParamId + "]";

        clonedParam.data( "param_id", newParamId );
        $( "input.custom-param-name", clonedParam ).attr( "name", newParamName + "[name]" );
        $( "input.custom-param-value", clonedParam ).attr( "name", newParamName + "[value]" );
        clonedParam.css( "display", "flex" );
        clonedParam.insertBefore( $( ".insert-marker", redditParamsPanel ) );
    } );

    $( '#pys-add-condition .add-condition' ).on( 'click', function ( e ) {
        e.preventDefault();
        cloneEventCondition();
    } );

    //check for empty triggers
    if ( $( '.pys_conditions_wrapper .condition_group' ).length === 0 ) {
        $( '#pys-add-condition .add-condition' ).trigger( 'click' );
    }

    function toggleMergedGA() {
        let merged_ga_enabled = $( "#pys_event_ga_ads_enabled" ),
            card = merged_ga_enabled.closest( '.card' ),
            configured = +card.attr( 'data-configured' ) === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            if ( merged_ga_enabled.is( ":checked" ) ) {
                $( "#merged_analytics_panel" ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( "#merged_analytics_panel" ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $( '.gatags-not-configured-error' ).show();
            $( "#merged_analytics_panel" ).addClass( 'disabled' );
            merged_ga_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    toggleMergedGA();
    $( "#pys_event_ga_ads_enabled" ).on( 'click', function () {
        toggleMergedGA();
    } )

    function toggleGTMPanel() {
        let event_gtm_enabled = $( "#pys_event_gtm_enabled" ),
            card = event_gtm_enabled.closest( '.card' ),
            configured = +card.attr( 'data-configured' ) === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            if ( event_gtm_enabled.is( ":checked" ) ) {
                $( "#gtm_panel" ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( "#gtm_panel" ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $( '.gtm-not-configured-error' ).show();
            $( "#gtm_panel" ).addClass( 'disabled' );
            event_gtm_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    toggleGTMPanel();

    $( "#pys_event_gtm_enabled" ).on( 'click', function () {
        toggleGTMPanel()
    } )

    checkStepActive();
    calculateStepsNums();

    $( '.woo_initiate_checkout_enabled input[type="checkbox"]' ).on( 'change', function () {
        checkStepActive()
    } );
    $( '.checkout_progress input[type="checkbox"]' ).on( 'change', function () {
        calculateStepsNums();
    } );

    function calculateStepsNums() {
        let step = 2;
        $( '.checkout_progress' ).each( function ( index, value ) {
            if ( $( value ).find( "input:checked" ).length > 0 ) {
                $( value ).find( ".step" ).text( "STEP " + step + ": " );
                step++;
            } else {
                $( value ).find( ".step" ).text( "" );
            }
        } );
    }

    function checkStepActive() {
        if ( $( '.woo_initiate_checkout_enabled input[type="checkbox"]' ).is( ':checked' ) ) {
            $( '.checkout_progress .secondary-switch' ).removeClass( "disabled" );
            $( '.checkout_progress input[type="checkbox"]' ).removeAttr( "disabled" );
            $( '.woo_initiate_checkout_enabled .step' ).text( "STEP 1:" );
        } else {
            $( '.checkout_progress input' ).prop( 'checked', false );
            $( '.checkout_progress .secondary-switch' ).addClass( "disabled" );
            $( '.checkout_progress input[type="checkbox"]' ).attr( "disabled", "disabled" );
            $( '.woo_initiate_checkout_enabled .step' ).text( "" );
        }
        calculateStepsNums();
    }

    updatePurchaseFDPValue( $( "#pys_facebook_fdp_purchase_event_fire" ) );
    $( "#pys_facebook_fdp_purchase_event_fire" ).on( 'change', function () {

        updatePurchaseFDPValue( this );
    } );

    updateAddToCartFDPValue( $( "#pys_facebook_fdp_add_to_cart_event_fire" ) );
    $( "#pys_facebook_fdp_add_to_cart_event_fire" ).on( 'change', function () {

        updateAddToCartFDPValue( this );
    } );

    updatePostEventFields();

    $( ".pys_event_trigger_type" ).on( 'change', function () {
        updatePostEventFields();
    } );

    $(document).on('change', '.event_trigger .pys_number_page_visit_triggers, .event_trigger .pys_email_link_triggers', function() {
        if ( $( this ).val() === 'any' ) {
            $( this ).closest( '.event_trigger' ).find( '.trigger_url' ).hide();
        } else {
            $( this ).closest( '.event_trigger' ).find( '.trigger_url' ).show();
        }
    } );

    $( ".action_old,.action_g4,.action_merged_g4" ).on( 'change', function () {
        let value = $( this ).val(),
            ga_param_list = '',
            ga_ads_param_list = '';

        $( ".ga-param-list, .ga-ads-param-list" ).slideUp( 200, function () {
            $( this ).html( "" );
            for ( let i = 0; i < ga_fields.length; i++ ) {
                if ( ga_fields[ i ].name == value ) {
                    ga_fields[ i ].fields.forEach( function ( el ) {
                        ga_param_list += '<div class="ga_param mb-24">\n' +
                            '<div class="mb-8">' +
                            '<label class="custom-event-label">' + el.name + '</label>' +
                            '</div>' +
                            '<input type="text" name="pys[event][ga_params][' + el.name + ']" class="input-standard">' +
                            ' </div>';
                        ga_ads_param_list += '<div class="ga_ads_param mb-24">\n' +
                            '<div class="mb-8">' +
                            '<label class="custom-event-label">' + el.name + '</label>' +
                            '</div>' +
                            '<input type="text" name="pys[event][ga_ads_params][' + el.name + ']" class="input-standard">' +
                            ' </div>';
                    } );
                    break;
                }
            }

            if ( ga_param_list.length > 0 ) {
                $( ".ga-param-list" ).append( ga_param_list ).slideDown( 400 );
            }

            if ( ga_ads_param_list.length > 0 ) {
                $( ".ga-ads-param-list" ).append( ga_ads_param_list ).slideDown( 400 );
            }
        } );

        let group = $( 'option:selected', this ).attr( 'group' );
        $( this ).parent().siblings( '#ga_ads_event_action_group' ).val( group );

        if ( group == "Retail/Ecommerce" ) {
            $( ".ga_woo_info" ).slideDown( 400 );
        } else {
            $( ".ga_woo_info" ).slideUp( 400 );
        }
        updateGAActionSelector();
    } );

    let action_merged_g4 = $( ".action_merged_g4" );

    if ( action_merged_g4.length > 0 ) {
        var value = $( '.action_merged_g4' ).val();
        if ( $( ".ga-ads-param-list .ga_ads_param" ).length == 0 ) {
            for ( i = 0; i < ga_fields.length; i++ ) {
                if ( ga_fields[ i ].name == value ) {
                    ga_fields[ i ].fields.forEach( function ( el ) {
                        $( ".ga-ads-param-list" ).append( '<div class="row mb-3 ga_ads_param">\n' +
                            '<label class="col-5">' + el.name + '</label>' +
                            '<div class="col-4">' +
                            '<input type="text" name="pys[event][ga_ads_params][' + el.name + ']" class="form-control">' +
                            '</div>' +
                            ' </div>' );
                    } );
                    break;
                }
            }
        }

        let group = $( 'option:selected', action_merged_g4 ).attr( 'group' );
        group = group ? group : "All Properties";
        action_merged_g4.parent().siblings( '#ga_ads_event_action_group' ).val( group );

        if ( group == "Retail/Ecommerce" ) {
            $( ".ga_woo_info" ).attr( 'style', "display: block" );
        } else {
            $( ".ga_woo_info" ).attr( 'style', "display: none" );
        }
        updateGAActionSelector();
    }

    function updateGAActionSelector() {
        if ( $( '.action_g4' ).length > 0 ) {
            if ( $( '.action_old' ).val() === "_custom" || $( '.action_old' ).val() === "CustomEvent" ) {
                $( '#ga-custom-action_old' ).css( 'display', 'block' )
            } else {
                $( '#ga-custom-action_old' ).css( 'display', 'none' )
            }
            if ( $( '.action_g4' ).val() === "_custom" || $( '.action_g4' ).val() === "CustomEvent" ) {
                $( '#ga-custom-action_g4' ).css( 'display', 'block' );
            } else {
                $( '#ga-custom-action_g4' ).css( 'display', 'none' )
            }
        }
        if ( $( '.action_merged_g4' ).length > 0 ) {
            if ( $( '.action_merged_g4' ).val() === "_custom" || $( '.action_merged_g4' ).val() === "CustomEvent" ) {
                $('.ga_ads_custom_event_action').find('input[id*="_custom_event_action"]').attr('required', 'required')
                $( '#ga-ads-custom-action_g4' ).slideDown(400);
            } else {
                $('.ga_ads_custom_event_action').find('input[id*="_custom_event_action"]').removeAttr('required');
                $( '#ga-ads-custom-action_g4' ).slideUp(400)
            }
        }
    }

    let action_gtm = $( ".action_gtm" );

    action_gtm.on( 'change', function () {
        let value = $( this ).val(),
            gtm_param_list = '';

        $( ".gtm-param-list" ).slideUp(200, function () {
            $( this ).html( "" );

            for ( let i = 0; i < gtm_fields.length; i++ ) {
                if ( gtm_fields[ i ].name == value ) {
                    gtm_fields[ i ].fields.forEach( function ( el ) {
                        gtm_param_list += '<div class="mb-24 gtm_param">' +
                            '<div class="mb-8">' +
                            '<label class="custom-event-label">' + el.name + '</label>' +
                            '</div>' +
                            '<input type="text" name="pys[event][gtm_params][' + el.name + ']" class="form-control input-standard">' +
                            ' </div>';
                    } );
                    break;
                }
            }

            if ( gtm_param_list.length > 0 ) {
                $( ".gtm-param-list" ).append( gtm_param_list ).slideDown( 400 );
            }
        });

        let group = $( 'option:selected', this ).attr( 'group' );
        $( this ).parent().siblings( '#gtm_event_action_group' ).val( group );

        if ( group == "Retail/Ecommerce" ) {
            $( ".gtm_woo_info" ).slideDown(400);
        } else {
            $( ".gtm_woo_info" ).slideUp(400);
        }
        updateGTMActionSelector();
    } )

    if(action_gtm.length > 0) {
        let value = $('.action_gtm').val(),
            gtm_param_list = '';

        if($(".gtm-param-list .gtm_param").length == 0) {
            for(let i=0;i<gtm_fields.length;i++){
                if(gtm_fields[i].name == value) {
                    gtm_fields[ i ].fields.forEach( function ( el ) {
                        gtm_param_list += '<div class="mb-24 gtm_param">' +
                            '<div class="mb-8">' +
                            '<label class="custom-event-label">' + el.name + '</label>' +
                            '</div>' +
                            '<input type="text" name="pys[event][gtm_params][' + el.name + ']" class="form-control input-standard">' +
                            ' </div>';
                    } );
                    break;
                }
            }

            if ( gtm_param_list.length > 0 ) {
                $( ".gtm-param-list" ).append( gtm_param_list ).slideDown( 400 );
            }
        }

        let group = $( 'option:selected', action_gtm ).attr( 'group' );
        group = group ? group : "All Properties";
        action_gtm.parent().siblings( '#gtm_event_action_group' ).val( group );

        if($('option:selected', this).attr('group') == "Retail/Ecommerce") {
            $(".gtm_woo_info").attr('style',"display: block");
        } else {
            $(".gtm_woo_info").attr('style',"display: none");
        }
        updateGTMActionSelector();
    }


    function updateGTMActionSelector() {
        if ( $( '.action_gtm' ).length > 0 ) {
            if ( $( '.action_gtm' ).val() === "_custom" || $( '.action_gtm' ).val() === "CustomEvent" ) {
                $( '#gtm-custom-action_g4' ).find('input[id*="_custom"]').attr('required', 'required');
                $( '#gtm-custom-action_g4' ).slideDown( 400 );
            } else {
                $( '#gtm-custom-action_g4' ).find('input[id*="_custom"]').removeAttr('required');
                $('.custom-event-type-error').remove();
                $( '#gtm-custom-action_g4' ).slideUp( 400 );
            }
        }
    }

    $( '.gtm-custom-param-list' ).on( "click", '.gtm-custom-param .button-remove-row', function () {
        let messageContainer = $( "#custom-param-message" );

        $( this ).parents( '.gtm-custom-param' ).remove();
        if ( messageContainer.length && $( ".gtm-custom-param-list .gtm-custom-param" ).length < 5 ) {
            messageContainer.slideUp( 400 );
        }
    } );

    $( '.add-gtm-parameter' ).on( 'click', function () {
        let currentCount = $( ".gtm-custom-param-list .gtm-custom-param" ).length,
            messageContainer = $( "#custom-param-message" );

        if ( currentCount < 5 ) {
            let index = currentCount + 1;
            $( ".gtm-custom-param-list" ).append( '<div class="gtm-custom-param" data-param_id="' + index + '">' +
                '<div class="mt-24 d-flex align-items-center">' +
                '<div>' +
                '<input type="text" placeholder="Enter name" class="custom-param-name input-standard"' +
                ' name="pys[event][gtm_custom_params][' + index + '][name]"' +
                ' value="">' +
                '</div>' +
                '<div class="ml-16">' +
                '<input type="text" placeholder="Enter value" class="custom-param-value input-standard"' +
                ' name="pys[event][gtm_custom_params][' + index + '][value]"' +
                ' value="">' +
                '</div>' +
                '<button type="button" class="btn button-remove-row">' +
                '<i class="icon-delete" aria-hidden="true"></i>' +
                '</button>' +
                '</div>' +
                '</div>' );
            if ( messageContainer.length ) {
                messageContainer.slideUp( 400 );
            }
        } else {
            if ( messageContainer.length ) {
                messageContainer.text( "You can add up to 5 custom parameters only." );
                messageContainer.slideDown( 400 );
            } else {
                $(".gtm-custom-param-list").after('<div class="critical_message mt-24" id="custom-param-message">You can add up to 5 custom parameters only.</div>');
            }
        }
    } );

    $('.ga-custom-param-list').on("click",'.ga-custom-param .remove-row',function(){
       $(this).parents('.ga-custom-param').remove();
    });

    $( '.add-ga-ads-parameter' ).on( 'click', function () {
        let index = $( ".ga-ads-custom-param-list .ga-ads-custom-param" ).length + 1;

        $( ".ga-ads-custom-param-list" ).append( '<div class="ga-ads-custom-param" data-param_id="' + index + '">' +
            '<div class="mt-24 d-flex align-items-center">' +
            '<div>' +
            '<input type="text" placeholder="Enter name" class="custom-param-name input-standard"' +
            ' name="pys[event][ga_ads_custom_params][' + index + '][name]"' +
            ' value="">' +
            '</div>' +
            '<div class="ml-16">' +
            '<input type="text" placeholder="Enter value" class="custom-param-name input-standard"' +
            ' name="pys[event][ga_ads_custom_params][' + index + '][value]"' +
            ' value="">' +
            '</div>' +
            '<div>' +
            '<button type="button" class="btn button-remove-row">' +
            '<i class="icon-delete" aria-hidden="true"></i>' +
            '</button>' +
            '</div>' +
            '</div>' );
    } );

    $( "#import_events_file" ).on( 'change', function () {
        var fd = new FormData();
        fd.append( "_wpnonce", $( "#import_events_file_nonce" ).val() );
        fd.append( "action", "pys_import_events" );
        fd.append( $( this ).attr( "name" ), $( this ).prop( 'files' )[ 0 ] );

        $.ajax( {
            url: ajaxurl,
            data: fd,
            processData: false,
            contentType: false,
            type: 'POST',
            success: function ( data ) {
                if ( data.success ) {
                    location.reload();
                } else {
                    alert( data.data )
                }

            }, error: function ( data ) {
                console.log( data );
            }
        } );
    } );



    function updateAddToCartFDPValue( input ) {
        if ( $( input ).val() == "scroll_pos" ) {
            $( "#fdp_add_to_cart_event_fire_scroll_block" ).show();
            $( "#pys_facebook_fdp_add_to_cart_event_fire_css" ).hide()
        } else if ( $( input ).val() == "css_click" ) {
            $( "#fdp_add_to_cart_event_fire_scroll_block" ).hide();
            $( "#pys_facebook_fdp_add_to_cart_event_fire_css" ).show()
        } else {
            $( "#fdp_add_to_cart_event_fire_scroll_block" ).hide();
            $( "#pys_facebook_fdp_add_to_cart_event_fire_css" ).hide()
        }
    }

    function updatePurchaseFDPValue( input ) {
        if ( $( input ).val() == "scroll_pos" ) {
            $( "#fdp_purchase_event_fire_scroll_block" ).show();
            $( "#pys_facebook_fdp_purchase_event_fire_css" ).hide()
        } else if ( $( input ).val() == "css_click" ) {
            $( "#fdp_purchase_event_fire_scroll_block" ).hide();
            $( "#pys_facebook_fdp_purchase_event_fire_css" ).show()
        } else {
            $( "#fdp_purchase_event_fire_scroll_block" ).hide();
            $( "#pys_facebook_fdp_purchase_event_fire_css" ).hide()
        }
    }

    function updatePostEventFields() {
        const arr_form_trigger = [ "CF7", "fluentform", "formidable", "forminator", "gravity", "ninjaform", "wpforms", "wsform" ],
            triggerGroup = $( ".trigger_group" ),
            fire_once = $( "#fire_event_once" );

        let available_triggers = [];
        fire_once.show();

        if ( triggerGroup.length > 0 ) {
            $.each( triggerGroup, function ( index, trigger ) {
                trigger = $( trigger );

                let url_filter = trigger.find( ".url_filter_panel" ),
                    trigger_type = trigger.find( '.pys_event_trigger_type' ).val(),
                    embedded_video_view = trigger.find( ".embedded_video_view" ),
                    post_type = trigger.find( ".trigger_post_type" ),
                    post_type_error = trigger.find( ".post_type_error" ),
                    video_view_error = trigger.find( ".video_view_error" ),
                    elementor_form = trigger.find( ".elementor_form" ),
                    elementor_form_error = trigger.find( ".elementor_form_error" );

                available_triggers.push( trigger_type );

                trigger.find( ".trigger_number_page_visit" ).css( "display", "none" );
                if ( trigger_type == "post_type" ) {
                    trigger.find( ".event-delay" ).css( "display", "flex" );
                    post_type.show();
                    url_filter.hide();
                    post_type_error.show();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide()
                } else if ( trigger_type == "number_page_visit" ) {
                    trigger.find( ".trigger_number_page_visit" ).css( "display", "flex" );
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide();
                } else if(trigger_type == "home_page") {
                    trigger.find(".event-delay").css("display", "flex");
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide();
                } else if(trigger_type == "add_to_cart") {
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide();
                } else if(trigger_type == "purchase") {
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide();
                } else if(trigger_type == "elementor_form") {
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.show();
                    elementor_form_error.hide();
                } else if ( trigger_type == "video_view" ) {
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.show();
                    video_view_error.hide();
                } else if($.inArray(trigger_type, arr_form_trigger) != -1 || trigger_type == "email_link") {
                    url_filter.hide();
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide();
                } else {
                    post_type_error.hide();
                    post_type.hide();
                    embedded_video_view.hide();
                    video_view_error.hide();
                    elementor_form.hide();
                    elementor_form_error.hide();
                }
            } )
        }

        if ( available_triggers.length > 0 ) {

            let i = available_triggers.indexOf( 'number_page_visit' ),
                number_page_visit = [];

            while ( i !== -1 ) {
                number_page_visit.push( i );
                i = available_triggers.indexOf( 'number_page_visit', i + 1 );
            }

            if ( available_triggers.length === number_page_visit.length ) {
                fire_once.hide();
            }
        }
    }

    $( document ).on( 'change', '.ga_tracking_id,#pys_ga_tracking_id_0', function () {
        let text = '<span class="not-support-tag form-text text-small">We identified this tag as a Google Analytics Universal property.</span>'
        if ( $( this ).val().indexOf( 'G' ) === 0 ) {
            text = '<span class="form-text text-small">We identified this tag as a GA4 property.</span>';
        }
        $( this ).next().html( text );
    } );

    /**
     * OpenAI Edit Event
     */
    if ( $( '#pys_event_openai_event_type' ).length > 0 ) {

        $( '#pys_event_openai_event_type' ).on( 'change', function () {
            updateOpenAIEventParamsForm();
        } );

        $( '#pys_event_openai_params_enabled' ).on( 'change', function () {
            updateOpenAIParamFormVisibility();
        } );

        updateOpenAICustomEventNameVisibility();
        updateOpenAIParamFormVisibility();
    }

    function openAIIsCustomEventType() {
        return String( $( '#pys_event_openai_event_type' ).find( ':selected' ).data( 'data-type' ) ) === 'custom';
    }

    /**
     * The event NAME belongs to the `custom` type alone -- it is what OpenAI
     * sends as custom_event_name, and the other types have names of their own.
     */
    function updateOpenAICustomEventNameVisibility( animate ) {
        let allowed = openAIIsCustomEventType(),
            $name = $( '.openai-custom-event-type' ),
            $input = $name.find( 'input[id*="_custom_event_type"]' );

        if ( allowed ) {
            $input.attr( 'required', 'required' );
            animate ? $name.slideDown( 400 ) : $name.show();
        } else {
            $input.removeAttr( 'required' );
            $( '.custom-event-type-error' ).remove();
            animate ? $name.slideUp( 400 ) : $name.hide();
        }
    }

    /**
     * Rebuild the standard fields for the chosen event type: the previous ones
     * are removed and the fields of the chosen shape are appended in order.
     */
    function updateOpenAIEventParamsForm() {
        let $select = $( '#pys_event_openai_event_type' );

        if ( $select.length === 0 ) {
            return;
        }

        let $panel = $( '#openai_params_panel' ),
            fields = $select.find( ':selected' ).data( 'fields' ) || [];

        updateOpenAICustomEventNameVisibility( true );

        $panel.find( '.param-field-wrapper' ).remove();

        fields.forEach( function ( item ) {
            let $field = $( renderOpenAIField( item ) );

            if ( item.label === 'currency' ) {
                $field.find( 'input' )
                    .attr( 'pattern', '[A-Za-z]{3}' )
                    .attr( 'maxlength', '3' )
                    .attr( 'placeholder', 'USD' )
                    .attr( 'list', 'pys-openai-currencies' )
                    .attr( 'title', 'Three-letter ISO 4217 code, for example USD' );
            }

            if ( item.label === 'amount' ) {
                $field.find( 'input' ).attr( 'placeholder', '129.99' );
            }

            $panel.append( $field );
        } );

        updateOpenAIParamFormVisibility();
    }

    /** One standard field, in the shape the card renders server-side. */
    function renderOpenAIField( data ) {
        return '<div class="mt-24 param-field-wrapper" data-param-key="' + data.label + '">' +
            '<div class="mb-8">' +
            '<label class="custom-event-label">' + ( data.ui_label || data.label ) + '</label>' +
            '</div>' +
            '<input type="text" name="' + data.name + '" value="" placeholder="" class="input-standard">' +
            '</div>';
    }

    function updateOpenAIParamFormVisibility() {
        if ( $( '#pys_event_openai_params_enabled:checked' ).length > 0 ) {
            $( '#openai_params_panel' ).slideDown( 400 );
        } else {
            $( '#openai_params_panel' ).slideUp( 400 );
        }
    }

    function updateOpenAIPanelVisibility() {
        let openai_enabled = $( '#pys_event_openai_enabled' ),
            card = openai_enabled.closest( '.card' ),
            configured = +card.attr( 'data-configured' ) === 1,
            pixel_status = card.find( '.custom-event-pixel-status .pixel-status' );

        if ( configured ) {
            $( '.openai-not-configured-error' ).hide();

            if ( openai_enabled.is( ':checked' ) ) {
                $( '#openai_panel' ).removeClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).show();
                pixel_status.find( '.pixel-disabled' ).hide();
            } else {
                $( '#openai_panel' ).addClass( 'disabled' );
                pixel_status.find( '.pixel-enabled' ).hide();
                pixel_status.find( '.pixel-disabled' ).show();
            }
        } else {
            $( '.openai-not-configured-error' ).show();
            $( '#openai_panel' ).addClass( 'disabled' );
            openai_enabled.prop( 'checked', false ).prop( 'disabled', true );
        }
    }

    if ( $( '#pys_event_openai_enabled' ).length > 0 ) {

        updateOpenAIPanelVisibility();

        $( '#pys_event_openai_enabled' ).on( 'click', function () {
            updateOpenAIPanelVisibility();
        } );
    }

    function renderField( data ) {
        if ( data.type === "input" ) {
            return '<div class="mt-24 param-field-wrapper">' +
                '<div class="mb-8">' +
                '<label class="custom-event-label">' + ( data.ui_label || data.label ) + '</label>' +
                '</div>' +
                '<input type="text" name="' + data.name + '" value="" placeholder="" class="input-standard">' +
                '</div>';
        }
    }
    $( "#pys_core_automatic_events_enabled, #pys_core_fdp_enabled" ).on("change",function () {
        let $cardHeader = $( this ).parents( ".card-header" ),
            $headSwitch = $cardHeader.find( ".card-collapse" ),
            $body = $( this ).parents( ".card" ).children( ".card-body" );
        if ( $( this ).is( ':checked' ) ) {
            $headSwitch.css( "display", "block" );
        } else {
            $body.slideUp( 400 );
            $headSwitch.css( "display", "none" );
            $cardHeader.removeClass( "header-opened" );
        }
    } )

    //toggle card (dashboard)
    let $disable_card = $( "#pys .disable-card .custom-switch-input" );
    $disable_card.on( "change", function () {
        toggleDashboardAutomaticEventsCard( $( this ) );
    } )

    $disable_card.each( function () {
        toggleDashboardAutomaticEventsCard( $( this ) );
    } )

    function toggleDashboardAutomaticEventsCard( $card ) {
        let $header = $card.closest( ".disable-card-wrap" ),
            $headSwitch = $header.find( ".card-collapse" ),
            $body = $card.closest( ".card" ).children( ".card-body" ),
            $disable_card = $card.closest( ".disable-card" );

        if ( $card.is( ':checked' ) ) {
            $headSwitch.css( "display", "flex" );
            $disable_card.removeClass( "disabled" );
        } else {
            $body.removeClass( "show" );
            $body.slideUp( 400 );
            $headSwitch.css( "display", "none" );
            $header.removeClass( "header-opened" );
            $disable_card.addClass( "disabled" );
        }
    }

    $("#pys").on("click", ".copy_text", function () {
        let textToCopy = $(this).text();
        let popoverIcon = $(this).find(".copy-icon")[0];

        navigator.clipboard.writeText(textToCopy).then(() => {
            const instance = popoverIcon._tippy;
            if (instance) {
                instance.show();
            }
        }).catch(err => console.error("Error copied: ", err));
    })

    $( "#pys .pys_utm_builder .utm, #pys .pys_utm_builder .site_url" ).on( "input", function () {

        updateBuilderUrl()
    } )

    function updateBuilderUrl() {
        let utms = ""
        let urls = $( "#pys .pys_utm_builder .site_url" ).val()
        $( "#pys .pys_utm_builder .utm" ).each( function () {
            if ( $( this ).val() != "" ) {
                if ( utms === "" ) {
                    utms = $( this ).data( 'type' ) + "=" + $( this ).val()
                } else {
                    utms += "&" + $( this ).data( 'type' ) + "=" + $( this ).val()
                }
            }
        } )
        if ( utms != "" ) {
            utms = "?" + utms
        }
        $( "#pys .build_utms_with_url span.insert" ).text( urls + utms )
        $( "#pys .build_utms span.insert" ).text( utms )
    }

    updateBuilderUrl()

    $body = $( 'body' );
    $body.on( 'change', '.plate #pys_ga_use_server_api', function () {
        if ( this.checked == '1' ) {
            $( this ).parents( '.plate' ).find( '#pys_ga_server_access_api_token_0' ).removeAttr( 'disabled' )
        } else {
            $( this ).parents( '.plate' ).find( '#pys_ga_server_access_api_token_0' ).attr( 'disabled', 'disabled' )
        }
    } )

    const $inputWrapperList = $( '.input-number-wrapper' );

    $inputWrapperList.each( function () {
        addInputNumberListener( $( this ) );
    } );

    function addInputNumberListener( $wrapper ) {
        const $input = $wrapper.find( 'input' );
        const incrementation = Number( $input.attr( 'step' ) ) || 1;

        $wrapper.find( '.increase' ).on( 'click', function ( e ) {
            e.preventDefault();
            incInputNumber( $input, incrementation );
        } );

        $wrapper.find( '.decrease' ).on( 'click', function ( e ) {
            e.preventDefault();
            incInputNumber( $input, -incrementation );
        } );
    }

    function incInputNumber( $input, step ) {

        if ( !$input.is( ':disabled' ) ) {
            let val = Number( $input.val() );

            if ( isNaN( val ) ) val = 0;
            val += +step;

            const max = $input.attr( 'max' );
            const min = $input.attr( 'min' );

            if ( max !== undefined && val > Number( max ) ) {
                val = Number( max );
            } else if ( min !== undefined && val < Number( min ) ) {
                val = Number( min );
            } else if ( val < 0 ) {
                val = 0;
            }

            $input.val( val ).attr( 'value', val );
        }
    }

    $('#pys_event_title').on( "change", function ( e ) {
        const value = $(this).val();
        $.ajax( {
            url: ajaxurl,
            data: {
                action: 'get_transform_title',
                _wpnonce: $( '#get_transform_title_wpnonce' ).val(),
                title: value
            },
            type: 'POST',
            success: function ( data ) {
                $('#manual_custom_object_name').text(data.data.title);
                $('input#pys_event_gtm_custom_object_name').val(data.data.title);
            }, error: function ( data ) {
                console.log( data );
            }
        } );

    });

    $('input#pys_event_gtm_custom_object_name').on( "input", function ( e ) {
        const value = $(this).val();
        $('#manual_custom_object_name').text(value);
    });



    $('#pys-save-settings').on('click', function () {
        $('#pys-form').submit();
    });

    // Custom validation for custom event type fields
    $('#pys-form').on('submit', function (e) {
        // Find all custom event inputs with required attribute (event_type, event_action, custom fields)
        let $requiredCustomEventInputs = $('input[id*="_custom_event_type"][required], input[id*="_custom_event_action"][required], input[id*="_custom"][required]');
        let hasError = false;
        let firstErrorInput = null;

        // Remove any existing error messages
        $('.custom-event-type-error').remove();

        $requiredCustomEventInputs.each(function () {
            let $input = $(this);
            let value = $input.val().trim();

            // Check if the input is visible and empty
            if ($input.is(':visible') && value === '') {
                hasError = true;

                if (!firstErrorInput) {
                    firstErrorInput = $input;
                }

                // Add error message after the input
                let errorMessage = '<div class="critical_message mt-8 custom-event-type-error">Add a name for your event, or select a standard event instead.</div>';
                $input.after(errorMessage);
            }
        });

        if (hasError) {
            e.preventDefault();

            // Scroll to the first error
            if (firstErrorInput) {
                $('html, body').animate({
                    scrollTop: firstErrorInput.offset().top - 100
                }, 500);

                // Focus on the first error input
                firstErrorInput.focus();
            }

            return false;
        }
    });

    // Remove error message when user starts typing
    $(document).on('input', 'input[id*="_custom_event_type"], input[id*="_custom_event_action"], input[id*="_custom"]', function () {
        $(this).next('.custom-event-type-error').remove();
    });

    $('.logs-wrapper .icon-trash').on('click', function (){
        $(this).closest('.card').addClass('loading');
    });

    $("#pys .logs_enable input[id$='logs_enable']").on('change', function () {
        let isChecked = $(this).prop("checked");
        let card = $(this).closest('.card');
        let textarea = card.find("textarea");
        if (isChecked) {
            textarea.prop("disabled", false);
        } else {
            textarea.prop("disabled", true);
        }
    });
    $(".licenses-wrapper .btn.btn-block").on("click", function() {
        const licenseBlock = $(this).closest(".card");
        const headButtonBlock = licenseBlock.find(".head-button-block");
        const passwordBlock = licenseBlock.find(".card-body .password-block");

        maskPassword(passwordBlock);

        headButtonBlock.find(".btn").hide();
        headButtonBlock.find(".icon-load").addClass("active");
        passwordBlock.find(".maskedInput").attr("disabled", true);
    });

    // ---- Server API dynamic warnings ----
    (function () {
        // data-pys-api-account (optional) names a second required field.
        function updateApiWarnings($container) {
            var $toggle = $container.find($container.attr('data-pys-api-toggle')).first();
            var $token = $container.find($container.attr('data-pys-api-token')).first();
            if (!$toggle.length || !$token.length) {
                return;
            }
            var accountSelector = $container.attr('data-pys-api-account');
            var $account = accountSelector ? $container.find(accountSelector).first() : $();
            var on = $toggle.is(':checked');
            var hasToken = $.trim($token.val() || '') !== '';
            var hasAccount = !$account.length || $.trim($account.val() || '') !== '';
            $container.find('.pys-capi-enable-warning').toggleClass('pys-capi-hidden', on);
            $container.find('.pys-capi-token-warning').toggleClass('pys-capi-hidden', !(on && !hasToken));
            $container.find('.pys-capi-account-warning').toggleClass('pys-capi-hidden', !(on && !hasAccount));
            $container.find('.pys-capi-warning-triangle').toggleClass('pys-capi-hidden', !(!on || !hasToken || !hasAccount));
        }

        $( document ).off('.pysApiWarnings').on('change.pysApiWarnings input.pysApiWarnings', '[data-pys-api-toggle] :input', function () {
            var $container = $( this ).closest('[data-pys-api-toggle]');
            var $field = $( this );
            var watched = [ 'data-pys-api-toggle', 'data-pys-api-token', 'data-pys-api-account' ].some(function (attr) {
                var selector = $container.attr(attr);
                return selector && $field.is(selector);
            });
            if (watched) {
                updateApiWarnings($container);
            }
        });
    })();
    // ---- / Server API dynamic warnings ----
} );

/* ------------------------------------------------------------------------
 * Cookie domain detection (admin side of the PHP <-> JS handshake).
 *
 * PHP has no Public Suffix List, so it learns which Domain attribute the
 * browser accepts from the front end (cookie pys_cd). That answer is per
 * site, but it travelled per visitor, so on every new visitor's first
 * request PHP did not know it yet and withheld _fbp / _fbc. The same probe
 * run once here, in an administrator's browser, stores the answer in the
 * cookie_domain option, and PHP writes both cookies on the first request
 * again. Posted only while PHP asks for it (option empty, no filter).
 *
 * probeCookieDomain() and cookieDomainAccepted() are the public.js ones,
 * verbatim; tools/tests/probe.js asserts the two copies stay identical.
 * ---------------------------------------------------------------------- */
(function () {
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

    function detectCookieDomain() {
        var data = (typeof window !== 'undefined') ? window.pysCookieDomainDetect : null;
        if (!data || !(data.detect === '1' || data.detect === 1 || data.detect === true)) return;
        if (!data.action || !data.nonce) return;
        var resolved = probeCookieDomain();
        var bare = resolved ? String(resolved).replace(/^\./, '') : '';
        // Host-only is an answer for the browser, but nothing to store: PHP
        // keeps waiting for a visitor's report, which is correct on such hosts.
        if (!bare || bare.indexOf('.') === -1) return;
        try {
            jQuery.post(ajaxurl, { action: data.action, nonce: data.nonce, domain: bare });
        } catch (e) {}
    }

    if (typeof document !== 'undefined' && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', detectCookieDomain);
    } else {
        detectCookieDomain();
    }
})();

/**
 * Links that point at one switch (for example from the purchase report on an
 * order page): open the cards around it and scroll it into view. A switch
 * input is hidden behind its styled label and its card or pixel row may be
 * collapsed, so the browser cannot scroll to it on its own.
 */
(function () {
    function showTarget() {
        var id = window.location.hash ? window.location.hash.slice(1) : '';
        if (!/^pys_[A-Za-z0-9_]+$/.test(id)) {
            return;
        }
        var el = document.getElementById(id);
        if (!el || !el.closest('#pys')) {
            return;
        }
        // After the page's own scripts have set their collapsed states.
        window.setTimeout(function () {
            var wait = 0;
            var node = el.parentElement;
            while (node && node.id !== 'pys') {
                var hidden = window.getComputedStyle(node).display === 'none';
                if (hidden && node.classList.contains('card-body')) {
                    node.style.display = 'block';
                    var header = node.parentElement ? node.parentElement.querySelector(':scope > .card-header, :scope > .card-video-header') : null;
                    if (header) {
                        header.classList.add('header-opened');
                    }
                } else if (hidden && node.classList.contains('pixel-data-wrap')) {
                    node.style.display = 'block';
                    var plate = node.closest('.pys-collapsed');
                    if (plate) {
                        plate.classList.remove('pys-collapsed');
                    }
                } else if (node.classList.contains('settings_content_wrap')) {
                    // A platform's settings panel: opened by the hidden checkbox before its heading row.
                    var sibling = node.previousElementSibling;
                    while (sibling && !sibling.classList.contains('general-settings-checkbox')) {
                        sibling = sibling.previousElementSibling;
                    }
                    if (sibling && !sibling.checked) {
                        sibling.checked = true;
                        wait = 700; // the panel opens with a transition
                    }
                }
                node = node.parentElement;
            }
            window.setTimeout(function () {
                var target = el;
                while (target && target.offsetParent === null && target.parentElement) {
                    target = target.parentElement;
                }
                if (!target) {
                    return;
                }
                var top = target.getBoundingClientRect().top + window.pageYOffset - 120;
                window.scrollTo({ top: top < 0 ? 0 : top, behavior: 'smooth' });
            }, wait);
        }, 400);
    }
    if (document.readyState === 'complete') {
        showTarget();
    } else {
        window.addEventListener('load', showTarget);
    }
})();
