// lib/functions.js
import axios from 'axios';

export const getBuffer = async (url, options = {}) => {
    try {
        const res = await axios({
            method: "get",
            url,
            headers: { 'DNT': 1, 'Upgrade-Insecure-Request': 1 },
            ...options,
            responseType: 'arraybuffer'
        });
        return res.data;
    } catch (e) {
        console.log(`[getBuffer] Error fetching buffer: ${e.message}`);
        return null;
    }
};
