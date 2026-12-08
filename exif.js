// exif.js (Main folder mein banayein)
import { Sticker, StickerTypes } from 'wa-sticker-formatter';

export const imageToWebp = async (media) => {
    const sticker = new Sticker(media, { 
        pack: 'SHAHZAD-MD', 
        author: 'SHAHZAD', 
        type: StickerTypes.FULL 
    });
    return await sticker.toBuffer();
};

export const videoToWebp = async (media) => {
    const sticker = new Sticker(media, { 
        pack: 'SHAHZAD-MD', 
        author: 'SHAHZAD', 
        type: StickerTypes.FULL 
    });
    return await sticker.toBuffer();
};

export const writeExifImg = async (media, options) => {
    const sticker = new Sticker(media.data, { 
        pack: options.packname || 'SHAHZAD-MD', 
        author: options.author || 'SHAHZAD', 
        type: StickerTypes.FULL 
    });
    return await sticker.toBuffer();
};

export const writeExifVid = async (media, options) => {
    const sticker = new Sticker(media, { 
        pack: options.packname || 'SHAHZAD-MD', 
        author: options.author || 'SHAHZAD', 
        type: StickerTypes.FULL 
    });
    return await sticker.toBuffer();
};

export const writeExif = async (media, options) => {
    const sticker = new Sticker(media.data, { 
        pack: options.packname || 'SHAHZAD-MD', 
        author: options.author || 'SHAHZAD', 
        type: StickerTypes.FULL 
    });
    return await sticker.toBuffer();
};
