window.state = window.state || {};
state = window.state;

state.core = (function () {

    const TABS = ['txt2img', 'img2img'];

    const INPUTS = { // Basic input elements
        'prompt': 'prompt',
        'negative_prompt': 'neg_prompt',
        'sampling_steps': 'steps',
        'hires_steps': 'hires_steps',
        'hires_scale': 'hr_scale',
        'hires_resize_x': 'hr_resize_x',
        'hires_resize_y': 'hr_resize_y',
        'hires_denoising_strength': 'denoising_strength',
        'hires_cfg_scale': 'hr_cfg',
        'hires_distilled_cfg_scale': 'hr_distilled_cfg',
        'hires_prompt': 'hires_prompt',
        'hires_negative_prompt': 'hires_neg_prompt',
        'distilled_cfg_scale': 'distilled_cfg_scale',
        'refiner_switch': 'switch_at',
        'upscaler_2_visibility': 'extras_upscaler_2_visibility',
        'upscaler_scale_by_resize': 'extras_upscaling_resize',
        'upscaler_scale_by_max_side_length': 'extras_upscale_max_side_length',
        'upscaler_scale_to_w': 'extras_upscaling_resize_w',
        'upscaler_scale_to_h': 'extras_upscaling_resize_h',
        'upscaler_scale_to_crop': 'extras_upscaling_crop',
        'width': 'width',
        'height': 'height',
        'batch_count': 'batch_count',
        'batch_size': 'batch_size',
        'cfg_scale': 'cfg_scale',
        'denoising_strength': 'denoising_strength',
        'resize_mode': 'resize_mode',
        'seed': 'seed',
    };

    const SELECTS = { // Dropdowns
        'sampling': 'sampling',
        'scheduler': 'scheduler',
        'hires_upscaler': 'hr_upscaler',
        'hires_checkpoint': 'hr_checkpoint',
        'hires_sampling': 'hr_sampler',
        'hires_scheduler': 'hr_scheduler',
        'refiner_checkpoint': 'checkpoint',
        'upscaler_1': 'extras_upscaler_1',
        'upscaler_2': 'extras_upscaler_2',
        'script': '#script_list',
    };

    const MULTI_SELECTS = { // Multi-select dropdowns
        'styles': 'styles'
    };

    const TOGGLE_BUTTONS = { // Toggle buttons
        'hires_fix': 'hr',
        'refiner': 'enable',
        'tiled_diffusion': 'MD-t2i-enabled',
    };

    // *** Exceptions *** //

    // Elements that don't have a tab prefix
    const ELEMENTS_WITHOUT_PREFIX = [
        'hires_checkpoint',
        'hires_sampling',
        'hires_scheduler',
        'hires_prompt',
        'hires_negative_prompt',
        'resize_mode',
        'upscaler_2_visibility',
        'upscaler_scale_by_resize',
        'upscaler_scale_by_max_side_length',
        'upscaler_scale_to_w',
        'upscaler_scale_to_h',
        'upscaler_scale_to_crop',
        'upscaler_1',
        'upscaler_2',
        'tiled_diffusion',
    ];

    // Elements that have the same id in different tabs
    const ELEMENTS_WITH_DUPLICATE_IDS = [
        'upscaler_2_visibility',
        'upscaler_scale_by_resize',
        'upscaler_scale_by_max_side_length',
        'upscaler_scale_to_w',
        'upscaler_scale_to_h',
        'upscaler_scale_to_crop',
        'upscaler_1',
        'upscaler_2',
        'tiled_diffusion',
    ];

    let store = null;

    // Functions that read the current value of every tracked element and write it to the store.
    // They run when the page is hidden or closed, so nothing typed is lost.
    const savers = [];
    // No flushing until saved values have been put back, so defaults never overwrite them.
    let restoring = true;

    function registerSaver(fn) {
        savers.push(fn);
    }

    function saveAll() {
        if (restoring || !store) {
            return;
        }
        savers.forEach(fn => {
            try {
                fn();
            } catch (error) {
                state.logging.warn('Saver failed', error);
            }
        });
    }

    function finishRestoring() {
        // Wait for the delayed input restores (~1.5s) and the queued dropdown selections
        if (typeof selectingQueue !== 'undefined' && selectingQueue >= 0) {
            setTimeout(finishRestoring, 500);
            return;
        }
        restoring = false;
        state.logging.log('Restore finished');
    }

    function bindPageLeave() {
        window.addEventListener('pagehide', saveAll);
        window.addEventListener('beforeunload', saveAll);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                saveAll();
            }
        });
    }

    function hasSetting(id, tab) {
        const suffix = tab ? `_${tab}` : '';
        return this[`state${suffix}`] && this[`state${suffix}`].indexOf(id) > -1;
    }

    function init() {
        fetch('/state/config.json?_=' + (+new Date()))
            .then(response => response.json())
            .then(config => {
                try {
                    config.hasSetting = hasSetting
                    load(config);
                } catch (error) {
                    state.logging.error(error);
                }
            })
            .catch(error => state.logging.error(error));
    }

    function forEachElement(list, config, action) {
        for (const [settingId, elementId] of Object.entries(list)) {
            // Elements without a tab prefix are the same element in every tab: handle them once
            const once = ELEMENTS_WITHOUT_PREFIX.indexOf(settingId) > -1;
            for (const tab of TABS) {
                if (config.hasSetting(settingId, tab)) {
                    try {
                        action(settingId, elementId, tab);
                    } catch (error) {
                        state.logging.error(`Failed to handle ${settingId} (${tab})`, error);
                    }
                    if (once) {
                        break;
                    }
                }
            }
        }
    }

    function executeElementHandler(handler, settingId, elementId, tab) {

        // Handler will use much slower '[id="elementId"]' selector if elementId is in ELEMENTS_WITH_DUPLICATE_IDS
        let useDuplicateIdsSelector = ELEMENTS_WITH_DUPLICATE_IDS.indexOf(settingId) > -1;

        if (ELEMENTS_WITHOUT_PREFIX.indexOf(settingId) > -1) {
            return handler(elementId, useDuplicateIdsSelector);
        } else {
            return handler(`${tab}_${elementId}`, useDuplicateIdsSelector);
        }
    }

    function getHandlerByElementId(settingId) {
        if (settingId in INPUTS) {
            return handleSavedInput;
        } else if (settingId in SELECTS) {
            return handleSavedSelects;
        } else if (settingId in MULTI_SELECTS) {
            return handleSavedMultiSelects;
        } else if (settingId in TOGGLE_BUTTONS) {
            return handleToggleButton;
        }
    }

    function load(config) {

        store = new state.Store();

        loadUI(config);
        restoreTabs(config);

        const ALL_ELEMENTS = Object.assign({}, INPUTS, SELECTS, MULTI_SELECTS, TOGGLE_BUTTONS);

        forEachElement(ALL_ELEMENTS, config, (settingId, elementId, tab) => {
            let method = getHandlerByElementId(settingId);
            if (method) {
                executeElementHandler(method, settingId, elementId, tab);
            } else {
                state.logging.warn(`Element handler not found for: ${elementId}`);
            }
        });

        handleExtensions(config);
        handleSettingsPage();

        bindPageLeave();
        setTimeout(finishRestoring, 3000);
    }

    function createHeaderButton(title, text, className, style, action) {

        const button = state.utils.html.create('button', {
            title: title,
            innerHTML: text,
            className: className,
        }, style);

        if (action) {
            button.addEventListener('click', action);
        }

        return button;
    }

    function createHeaderFileInput(title, text, className) {

        let inputId = 'state-import-file-inline';

        let importBtn = createHeaderButton(title,text, className, {
            display: 'none'
        }, () => {
            actions.importState(inputId);
        });

        let label = state.utils.html.create('label', {}, { cursor: 'pointer' });
        label.appendChild(state.utils.html.create('input', {
            type: 'file',
            id: inputId,
            accept: 'application/json',
        }, {
            display: 'none'
        }));
        label.appendChild(document.createTextNode(text));
        label.addEventListener('change', () => {
            importBtn.dispatchEvent(new Event('click'));
        });

        let button = createHeaderButton(title, '', className, {});
        button.appendChild(label);

        return {
            hiddenButton: importBtn,
            button: button
        };
    }

    // Where the header buttons go: right after "Diffusion in Low Bits" in Forge Neo,
    // else at the end of the first quicksettings row, else in #quicksettings itself.
    function getButtonAnchor() {
        const root = gradioApp();
        const dtype = root.getElementById('forge_ui_dtype');
        if (dtype && dtype.parentElement) {
            return { parent: dtype.parentElement, before: dtype.nextSibling };
        }
        const quickSettings = root.getElementById('quicksettings');
        if (!quickSettings) {
            return null;
        }
        const row = quickSettings.querySelector('.quicksettings_row');
        return { parent: row || quickSettings, before: null };
    }

    function loadUI(config) {

        const anchor = getButtonAnchor();
        if (!anchor) {
            state.logging.warn('Quicksettings not found, State buttons not added');
            return;
        }

        const root = gradioApp();
        const reference = root.getElementById('forge_refresh_checkpoint') || root.querySelector('#quicksettings button');
        const className = reference ? reference.className : state.utils.getButtonClass();
        const uiConfig = config['state_ui'];

        let group = root.getElementById('state_header_buttons');
        if (group) {
            group.remove();
        }
        group = state.utils.html.create('div', { id: 'state_header_buttons' });
        anchor.parent.insertBefore(group, anchor.before);

        const add = element => {
            element.classList.add('state-header-button');
            group.appendChild(element);
        };

        if (!uiConfig || uiConfig.indexOf('Reset Button') > -1) {
            add(createHeaderButton('State: Reset', "*️⃣", className, {}, actions.resetAll));
        }

        if (!uiConfig || uiConfig.indexOf('Export Button') > -1) {
            add(createHeaderButton('State: Export', "📤", className, {}, actions.exportState));
        }

        if (!uiConfig || uiConfig.indexOf('Import Button') > -1) {
            let fileInput = createHeaderFileInput('State: Import', "📥", className);
            add(fileInput.hiddenButton);
            add(fileInput.button);
        }
    }

    // Get tab buttons with multiple fallback selectors for compatibility
    function getTabButtons() {
        var root = gradioApp();
        // Try multiple selectors for compatibility with different Gradio versions
        var tabs = root.querySelectorAll('#tabs > div:first-child button');
        if (!tabs.length) {
            tabs = root.querySelectorAll('#tabs .tab-nav button');
        }
        if (!tabs.length) {
            tabs = root.querySelectorAll('#tabs > .tabs > .tab-nav button');
        }
        if (!tabs.length) {
            // Gradio 4.x may have different structure
            tabs = root.querySelectorAll('#tabs button[role="tab"]');
        }
        if (!tabs.length) {
            tabs = root.querySelectorAll('#tabs > div > button');
        }
        return tabs;
    }

    // Get selected tab button with fallback
    function getSelectedTabButton() {
        var root = gradioApp();
        var selected = root.querySelector('#tabs .tab-nav button.selected');
        if (!selected) {
            selected = root.querySelector('#tabs button.selected');
        }
        if (!selected) {
            selected = root.querySelector('#tabs button[aria-selected="true"]');
        }
        return selected;
    }

    function restoreTabs(config) {

        if (! config.hasSetting('tabs')) {
            return;
        }

        const tabs = getTabButtons();
        const value = store.get('tab');

        if (value) {
            for (var i = 0; i < tabs.length; i++) {
                if (tabs[i].textContent === value) {
                    state.utils.triggerEvent(tabs[i], 'click');
                    break;
                }
            }
        }
        // Use this when onUiTabChange is fixed
        // onUiTabChange(function () {
        //     store.set('tab', getSelectedTabButton()?.textContent);
        // });
        bindTabClickEvents();
    }

    function bindTabClickEvents() {
        Array.from(getTabButtons()).forEach(tab => {
            tab.removeEventListener('click', storeTab);
            tab.addEventListener('click', storeTab);
        });
    }

    function storeTab() {
        // The clicked button is the new tab; .selected only moves after this handler runs
        if (this && this.textContent) {
            store.set('tab', this.textContent);
        } else {
            var selected = getSelectedTabButton();
            if (selected) {
                store.set('tab', selected.textContent);
            }
        }
        bindTabClickEvents(); // dirty hack here...
    }

    function getElement(id) {
        for (let i = 0; i < TABS.length; i++) {
            if (id.startsWith(`${TABS[i]}_#`)) {
                // handle elements with same ids in different tabs...
                return gradioApp().querySelector('#tab_' + id.replace(`${TABS[i]}_#`, `${TABS[i]} #`));
            }
        }
        return gradioApp().getElementById(id);
    }

    function handleSavedInput(id, duplicateIds) {

        let elements = null;

        if (duplicateIds) {
            elements = gradioApp().querySelectorAll(`[id="${id}"] textarea, [id="${id}"] input`);
        } else {
            elements = gradioApp().querySelectorAll(`#${id} textarea, #${id} input`);
        }

        const events = ['change', 'input'];

        if (! elements || ! elements.length) {
            state.logging.warn(`Input not found: ${id}`);
            return;
        }

        // Convert to array for easier handling
        elements = Array.from(elements);

        // For sliders with both number input and range, prefer number input for storage
        let primaryElement = elements.find(el => el.type === 'number') || elements[0];

        let forEach = function (action) {
            events.forEach(function(event) {
                elements.forEach(function (element) {
                    action.call(element, event);
                });
            });
        };

        // Attach event listeners to all elements
        forEach(function (event) {
            this.addEventListener(event, function () {
                let value = this.value;
                if (this.type && this.type === 'checkbox') {
                    value = this.checked;
                }
                store.set(id, value);
            });
        });

        registerSaver(function () {
            let value = primaryElement.type === 'checkbox' ? primaryElement.checked : primaryElement.value;
            store.set(id, value);
        });

        // Special handling for seed buttons
        if (id.indexOf('seed') > -1) {
            TABS.forEach(tab => {
                const seedInput = gradioApp().querySelector(`#${tab}_seed input[type="number"]`);
                if (!seedInput) return;
                ['random_seed', 'reuse_seed'].forEach(btnId => {
                    const btn = gradioApp().querySelector(`#${tab}_${btnId}`);
                    if (btn) {
                        btn.addEventListener('click', () => {
                            setTimeout(() => {
                                state.utils.triggerEvent(seedInput, 'change');
                            }, 100);
                        });
                    }
                });
            });
        }

        let value = store.get(id);

        if (! value) {
            return;
        }

        // Delay restoration to ensure UI and updateInput are ready
        // Use longer delay to ensure Gradio components are fully initialized
        setTimeout(function() {
            // Check if updateInput is available (it should be by now)
            if (typeof updateInput !== 'function') {
                state.logging.warn('updateInput not available yet, retrying...');
                setTimeout(function() {
                    restoreInputValue(id, elements, value);
                }, 500);
            } else {
                restoreInputValue(id, elements, value);
            }
        }, 1000);
    }

    function restoreInputValue(id, elements, value) {
        state.logging.log(`Attempting to restore ${id} with value: ${value}`);

        // Check element types
        let numberInput = elements.find(el => el.type === 'number');
        let rangeInput = elements.find(el => el.type === 'range');
        let textareaInput = elements.find(el => el.tagName === 'TEXTAREA');
        let textInput = elements.find(el => el.type === 'text');

        state.logging.log(`Found elements for ${id}: number=${!!numberInput}, range=${!!rangeInput}, textarea=${!!textareaInput}, text=${!!textInput}`);

        // For sliders (have both number and range), use special handler
        if (numberInput && rangeInput) {
            // Get the container element
            let container = numberInput.closest('.gradio-slider, [class*="slider"]') ||
                           numberInput.parentElement.parentElement;
            state.logging.log(`Updating slider container for ${id}`, container);
            state.utils.updateGradioSlider(container, value);

            // Verify the value was set
            setTimeout(function() {
                state.logging.log(`After restore - ${id} number value: ${numberInput.value}, range value: ${rangeInput.value}`);
            }, 100);
        } else if (numberInput) {
            // Just number input
            state.utils.setValue(numberInput, value, 'input');
            state.logging.log(`Restored number ${id}: ${value}`);
        } else if (textareaInput) {
            // For textareas (prompts)
            state.utils.setValue(textareaInput, value, 'input');
            state.logging.log(`Restored textarea ${id}: ${value}`);
        } else if (textInput) {
            // For text inputs
            state.utils.setValue(textInput, value, 'input');
            state.logging.log(`Restored text ${id}: ${value}`);
        } else if (rangeInput) {
            // Fallback to range input
            state.utils.setValue(rangeInput, value, 'input');
            state.logging.log(`Restored range ${id}: ${value}`);
        } else {
            // For any other elements, update all
            state.logging.log(`Restoring ${id} to all ${elements.length} elements`);
            elements.forEach(function (element) {
                state.utils.setValue(element, value, 'input');
            });
        }
    }

    function handleSavedSelects(id, duplicateIds) {
        if (duplicateIds) {
            const elements = gradioApp().querySelectorAll(`[id="${id}"]`);
            if (! elements || ! elements.length) {
                state.logging.warn(`Select not found: ${id}`);
                return;
            }
            elements.forEach(function (element) {
                state.utils.handleSelect(element, id, store);
            });
            registerSaver(() => {
                const value = state.utils.getDropdownValue(elements[0]);
                if (value) {
                    store.set(id, value);
                }
            });
        } else {
            const select = getElement(id);
            if (!select) {
                state.logging.warn(`Select not found: ${id}`);
                return;
            }
            state.utils.handleSelect(select, id, store);
            registerSaver(() => {
                const value = state.utils.getDropdownValue(select);
                if (value) {
                    store.set(id, value);
                }
            });
        }
    }

    function handleSavedMultiSelects(id, duplicateIds) {
        const select = gradioApp().getElementById(`${id}`);
        if (!select) {
            state.logging.warn(`Multi-select not found: ${id}`);
            return;
        }
        state.utils.handleMultipleSelect(select, id, store);
        registerSaver(() => {
            store.set(id, JSON.stringify(state.utils.getMultiSelectValues(select)));
        });
    }

    function handleToggleButton(id, duplicateIds) {

        let selector = duplicateIds ? `[id="${id}"]` : `#${id}`;

        // Try multiple selector patterns for compatibility
        var elements = gradioApp().querySelectorAll(`.input-accordion${selector}>.label-wrap`);
        if (!elements.length) {
            elements = gradioApp().querySelectorAll(`.input-accordion${selector} .label-wrap`);
        }
        if (!elements.length) {
            elements = gradioApp().querySelectorAll(`${selector} > .label-wrap`);
        }
        if (!elements.length) {
            elements = gradioApp().querySelectorAll(`${selector}.input-accordion > .label-wrap`);
        }

        const isOpen = function (labelWrap) {
            const parent = labelWrap.parentNode;
            // InputAccordion: open == enabled, mirrored by its hidden checkbox
            const checkbox = parent.querySelector('input[type="checkbox"]');
            if (parent.classList.contains('input-accordion') && checkbox) {
                return checkbox.checked;
            }
            return parent.classList.contains('input-accordion-open') ||
                   labelWrap.classList.contains('open') ||
                   state.utils.isAccordionOpen(parent);
        };

        elements.forEach(function (element) {
            if (store.get(id) === 'true' && !isOpen(element)) {
                state.utils.clickToggleMenu(element);
            }
            element.addEventListener('click', function () {
                // Gradio updates the open state after the click handler runs
                setTimeout(() => store.set(id, isOpen(element)), 300);
            });
            registerSaver(() => store.set(id, isOpen(element)));
        });
    }

    function handleExtensions(config) {
        if (config['state_extensions']) {
            config['state_extensions'].forEach(function (ext) {
                if (ext in state.extensions) {
                    try {
                        state.extensions[ext].init();
                    } catch (error) {
                        state.logging.error(`Extension handler failed: ${ext}`, error);
                    }
                }
            });
        }
    }

    function handleSettingsPage() {

        const page = gradioApp().querySelector('#settings_state');
        if (!page) {
            return;
        }
        state.utils.html.setStyle(page.querySelectorAll('fieldset'), {
            'marginTop': '20px',
            'marginBottom': '10px'
        });

        let buttonsContainer = gradioApp().querySelector('#settings_state_buttons');
        if (buttonsContainer) {
            buttonsContainer.parentNode.removeChild(buttonsContainer);
        }
        buttonsContainer = document.createElement('div');
        buttonsContainer.id = 'settings_state_buttons';

        let setCheckboxes = function (value, checkFunc) {
            checkFunc = checkFunc || function () { return true; };
            Array.from(page.querySelectorAll('input[type="checkbox"]')).forEach(function (el) {
                if (checkFunc(el)) {
                    if (el.checked !== value) {
                        el.checked = value;
                        state.utils.triggerEvent(el, 'change');
                    }
                } else if (el.checked === value) {
                    el.checked = !value;
                    state.utils.triggerEvent(el, 'change');
                }
            });
        };
        buttonsContainer.appendChild(state.utils.html.createButton('Select All', function () {
            setCheckboxes(true);
        }));
        buttonsContainer.appendChild(state.utils.html.createButton('Select All Except Seeds', function () {
            setCheckboxes(true, function (el) {
                return el.nextElementSibling.textContent.indexOf('seed') === -1;
            });
        }));
        buttonsContainer.appendChild(state.utils.html.createButton('Unselect All', function () {
            setCheckboxes(false);
        }));
        state.utils.html.setStyle(buttonsContainer, {
            'marginTop': '20px',
            'marginBottom': '10px'
        });
        buttonsContainer.appendChild(state.utils.html.create('hr'));
        buttonsContainer.appendChild(state.utils.html.create('div', { innerHTML: 'Actions' }, { marginBottom: '10px' }));
        buttonsContainer.appendChild(state.utils.html.createButton('Reset All', actions.resetAll));
        buttonsContainer.appendChild(state.utils.html.createButton('Export State', actions.exportState));
        buttonsContainer.appendChild(state.utils.html.createButton('Import State', actions.importState));
        buttonsContainer.appendChild(state.utils.html.create('input', {
            id: 'state-import-file', type: 'file', accept: 'application/json'
        }));
        page.appendChild(buttonsContainer);
    }

    let actions = {
        resetAll: function () {
            let confirmed = confirm('Reset all state values?');
            if (confirmed) {
                restoring = true; // keep the page-leave save from writing everything back
                store.clearAll();
                alert('All state values deleted!');
            }
        },
        exportState: function () {
            state.utils.saveFile('sd-webui-state', store.getAll());
        },
        importState: function (id) {
            const fileInput = gradioApp().getElementById(id || 'state-import-file');
            if (! fileInput.files || ! fileInput.files[0]) {
                alert('Please select a JSON file!');
                return;
            }
            const file = fileInput.files[0];
            const reader = new FileReader();
            reader.onload = function (event) {
                restoring = true; // keep the page-leave save from overwriting the import
                store.load(JSON.parse(event.target.result));
                window.location.reload();
            };
            reader.readAsText(file);
        }
    };

    return { init, saveAll };
}());
