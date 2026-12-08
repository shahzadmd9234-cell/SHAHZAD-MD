// lib/functions.js - Clean & Safe Version
import axios from 'axios';

export const getBuffer = async (url, options = {}) => {
    try {
        const res = await axios({
            method: "get",
            url,
            headers: {
                'DNT': 1,
                'Upgrade-Insecure-Request': 1
            },
            ...options,
            responseType: 'arraybuffer'
        });
        return res.data;
    } catch (e) {
        console.log(`[getBuffer] Error fetching buffer: ${e.message}`);
        return null;
    }
};

// Agar aapko future mein koi aur function chahiye ho toh yahan add kar sakte hain
