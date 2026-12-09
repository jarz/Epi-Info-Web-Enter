(function (global) {
    'use strict';

    var activeDialog = null;
    var dialogSequence = 0;

    function close() {
        if (activeDialog) {
            activeDialog.close();
        }
    }

    function show(options) {
        options = options || {};
        close();

        var previousFocus = document.activeElement;
        var backdrop = document.createElement('div');
        var panel = document.createElement('div');
        var title = document.createElement('h2');
        var content = document.createElement('div');
        var actions = document.createElement('div');
        var titleId = 'epi-mobile-dialog-title-' + (++dialogSequence);
        var buttons = options.buttons && options.buttons.length ? options.buttons : [{ label: 'OK' }];
        var preferredFocus = null;

        backdrop.className = 'epi-mobile-dialog-backdrop';
        panel.className = 'epi-mobile-dialog';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', titleId);
        title.className = 'epi-mobile-dialog-title';
        title.id = titleId;
        title.textContent = options.title || '';
        content.className = 'epi-mobile-dialog-content';
        actions.className = 'epi-mobile-dialog-actions';

        if (options.message !== undefined && options.message !== null) {
            var message = document.createElement('p');
            message.className = 'epi-mobile-dialog-message';
            message.textContent = options.message;
            content.appendChild(message);
        }

        if (options.content) {
            if (!options.content.nodeType) {
                throw new TypeError('Mobile dialog content must be a DOM node.');
            }
            content.appendChild(options.content);
        }

        panel.appendChild(title);
        panel.appendChild(content);
        panel.appendChild(actions);

        var state = {
            close: function () {
                document.removeEventListener('keydown', onKeyDown, true);
                backdrop.removeEventListener('click', onBackdropClick, false);
                if (backdrop.parentNode) {
                    backdrop.parentNode.removeChild(backdrop);
                }
                if (activeDialog === state) {
                    activeDialog = null;
                }
                if (previousFocus && document.documentElement.contains(previousFocus)) {
                    previousFocus.focus();
                }
            }
        };

        function onBackdropClick(event) {
            if (event.target === backdrop && options.dismissOnBackdrop !== false) {
                state.close();
            }
        }

        function onKeyDown(event) {
            if (event.key === 'Escape' || event.keyCode === 27) {
                event.preventDefault();
                if (options.dismissOnEscape !== false) {
                    state.close();
                }
                return;
            }

            if (event.key !== 'Tab' && event.keyCode !== 9) {
                return;
            }

            var focusable = panel.querySelectorAll(
                'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
            );
            if (!focusable.length) {
                event.preventDefault();
                panel.focus();
                return;
            }

            var first = focusable[0];
            var last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        for (var index = 0; index < buttons.length; index++) {
            (function (buttonOptions) {
                var button = document.createElement('button');
                button.type = 'button';
                button.className = 'epi-mobile-dialog-button';
                button.textContent = buttonOptions.label;
                button.addEventListener('click', function () {
                    state.close();
                    if (typeof buttonOptions.onClick === 'function') {
                        buttonOptions.onClick();
                    }
                });
                actions.appendChild(button);
                if (buttonOptions.autofocus) {
                    preferredFocus = button;
                }
            }(buttons[index]));
        }

        activeDialog = state;
        backdrop.appendChild(panel);
        document.body.appendChild(backdrop);
        backdrop.addEventListener('click', onBackdropClick, false);
        document.addEventListener('keydown', onKeyDown, true);

        var firstFocusable = panel.querySelector(
            'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        );
        if (preferredFocus || firstFocusable) {
            (preferredFocus || firstFocusable).focus();
        } else {
            panel.setAttribute('tabindex', '-1');
            panel.focus();
        }

        return state;
    }

    global.MobileDialogs = {
        show: show,
        close: close
    };
}(window));
