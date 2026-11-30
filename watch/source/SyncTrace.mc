using Toybox.Application.Storage;
using Toybox.Lang;

// Separate keys for foreground and background. Neither process rewrites the
// other's counters. One compact record per workout, cleared at reconciliation.
(:background)
module SyncTrace {
    function note(key, field, code) {
        try {
            var trace = Storage.getValue(key);
            if (!(trace instanceof Lang.Dictionary)) { trace = {}; }
            trace[field] = trace[field] == null ? 1 : trace[field] + 1;
            if (code != null) { trace["last_code"] = code; }
            Storage.setValue(key, trace);
        } catch (e) {
            // Diagnostics must not stop delivery.
        }
    }
}
