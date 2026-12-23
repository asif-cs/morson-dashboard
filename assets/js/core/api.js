/**
 * File: assets/js/core/api.js
 * Description: The only place that talks to the server.
 */

const Api = {
    /**
     * POST an action. Objects and arrays are sent as JSON. Rejects with an Error whose
     * message can be shown as is; error.data holds the full response, if there was one.
     */
    async post(action, fields = {}, { url = 'dashboard.php', keepalive = false } = {}) {
        const body = new FormData();
        body.append('action', action);
        for (const [key, value] of Object.entries(fields)) {
            if (value === null || value === undefined) continue;
            body.append(key, value instanceof Blob || typeof value !== 'object' ? value : JSON.stringify(value));
        }

        let response;
        try {
            response = await fetch(url, { method: 'POST', body, keepalive, headers: { 'X-CSRF-Token': window.Morson.csrf } });
        } catch {
            throw new Error('The server cannot be reached. Check the connection.');
        }
        if (response.redirected) throw new Error('You have been signed out. Sign in again in another tab, then retry.');

        const data = await response.json().catch(() => null);
        if (!data?.success) {
            const error = new Error(data?.error || `The server returned an error (${response.status}).`);
            error.status = response.status;
            error.data = data;
            throw error;
        }
        return data;
    },

    async uploadImage(file) {
        if (!file.type.startsWith('image/')) throw new Error('Use a JPG, PNG, GIF, WebP or SVG image.');
        return (await this.post('upload', { imageFile: file }, { url: 'upload_handler.php' })).url;
    }
};

window.Api = Api;
