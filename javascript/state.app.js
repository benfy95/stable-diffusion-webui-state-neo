window.state = window.state || {};
state = window.state;

// Forge Neo applies the UI Preset's defaults (steps, cfg, sampler, scheduler, ...) through
// load events right after the UI mounts. Restoring before they finish lets the preset
// overwrite the saved values, so count Gradio's requests and wait until they go quiet.
state.network = (function () {
    let inFlight = 0;
    let lastActivity = Date.now();
    const originalFetch = window.fetch;

    window.fetch = function () {
        inFlight++;
        lastActivity = Date.now();
        return originalFetch.apply(this, arguments).finally(() => {
            inFlight--;
            lastActivity = Date.now();
        });
    };

    function whenIdle(callback, quietMs, maxWaitMs) {
        quietMs = quietMs || 1000;
        maxWaitMs = maxWaitMs || 20000;
        const start = Date.now();
        (function check() {
            const now = Date.now();
            if ((inFlight <= 0 && now - lastActivity >= quietMs) || now - start >= maxWaitMs) {
                callback();
            } else {
                setTimeout(check, 100);
            }
        })();
    }

    return { whenIdle };
}());

document.addEventListener('DOMContentLoaded', function() {
    onUiLoaded(function () {
        state.network.whenIdle(state.core.init);
    });
});
