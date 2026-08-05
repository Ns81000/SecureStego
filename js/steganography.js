/**
 * steganography.js - LSB (Least Significant Bit) Steganography
 * Embeds and extracts encryption metadata from images
 */

'use strict';

import { debugError } from './logger.js';

// Constants
const HEADER_SIZE = 4; // 4 bytes for data length
const SALT_SIZE = 16; // bytes
const IV_SIZE = 12; // bytes

/**
 * Converts a number to a 4-byte array
 * @param {number} num - Number to convert
 * @returns {Uint8Array} 4-byte array
 */
function numberToBytes(num) {
    const bytes = new Uint8Array(4);
    bytes[0] = (num >> 24) & 0xFF;
    bytes[1] = (num >> 16) & 0xFF;
    bytes[2] = (num >> 8) & 0xFF;
    bytes[3] = num & 0xFF;
    return bytes;
}

/**
 * Converts a 4-byte array to a number
 * @param {Uint8Array} bytes - 4-byte array
 * @returns {number} Converted number
 */
function bytesToNumber(bytes) {
    return (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
}

/**
 * Generates a pseudo-random pixel permutation based on salt
 * @param {Uint8Array} salt - Salt to use as seed
 * @param {number} totalPixels - Total number of pixels available
 * @param {number} requiredPixels - Number of pixels needed
 * @returns {Uint32Array} Permutation of pixel indices
 */
function generatePixelPermutation(salt, totalPixels, requiredPixels) {
    // Use salt as seed for pseudo-random permutation
    // Simple deterministic shuffle using salt as entropy source
    const permutation = new Uint32Array(requiredPixels);
    
    // Create a simple PRNG seeded with salt
    let seed = 0;
    for (let i = 0; i < salt.length; i++) {
        seed = (seed << 8) | salt[i];
        seed = seed >>> 0; // Keep it as unsigned 32-bit
    }
    
    // Generate permutation using Linear Congruential Generator (LCG)
    // Constants from Numerical Recipes
    const a = 1664525;
    const c = 1013904223;
    const m = 4294967296; // 2^32
    
    for (let i = 0; i < requiredPixels; i++) {
        seed = (a * seed + c) % m;
        // Map to pixel index range, ensuring we don't exceed bounds
        permutation[i] = seed % totalPixels;
    }
    
    return permutation;
}

/**
 * Embeds data into an image using LSB steganography with pseudo-random pixel distribution
 * @param {HTMLCanvasElement} canvas - Canvas with the image
 * @param {Uint8Array} salt - Encryption salt
 * @param {Uint8Array} iv - Encryption IV
 * @returns {HTMLCanvasElement} Canvas with embedded data
 */
export function embedDataInImage(canvas, salt, iv) {
    try {
        const ctx = canvas.getContext('2d');
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const pixels = imageData.data;

        // Prepare data to embed: [length][salt][iv]
        const totalDataSize = SALT_SIZE + IV_SIZE;
        const dataToEmbed = new Uint8Array(HEADER_SIZE + totalDataSize);
        
        // Write header (data length)
        dataToEmbed.set(numberToBytes(totalDataSize), 0);
        
        // Write data
        let offset = HEADER_SIZE;
        dataToEmbed.set(salt, offset);
        offset += SALT_SIZE;
        dataToEmbed.set(iv, offset);

        // Check if image has enough capacity
        const bitsNeeded = dataToEmbed.length * 8;
        const totalPixels = (pixels.length / 4); // 4 values per pixel (RGBA)
        const bitsAvailable = totalPixels * 3; // 3 color channels per pixel (RGB)
        
        if (bitsNeeded > bitsAvailable) {
            throw new Error('Image is too small to embed the encryption data');
        }

        // Generate pseudo-random pixel permutation based on salt
        // This spreads embedded bits across the image instead of sequential placement
        const pixelPermutation = generatePixelPermutation(salt, totalPixels, Math.ceil(bitsNeeded / 3));
        
        // Embed data in LSB of RGB channels using permutation
        let dataIndex = 0;
        let bitIndex = 0;
        let permIndex = 0;
        
        while (dataIndex < dataToEmbed.length) {
            // Get pseudo-random pixel position
            const pixelIndex = pixelPermutation[permIndex] * 4;
            
            // Process R, G, B channels at this pixel (skip A)
            for (let channel = 0; channel < 3 && dataIndex < dataToEmbed.length; channel++) {
                const channelIndex = pixelIndex + channel;
                
                // Get the bit to embed
                const dataByte = dataToEmbed[dataIndex];
                const bit = (dataByte >> (7 - bitIndex)) & 1;
                
                // Clear LSB and set new bit
                pixels[channelIndex] = (pixels[channelIndex] & 0xFE) | bit;
                
                // Move to next bit
                bitIndex++;
                if (bitIndex === 8) {
                    bitIndex = 0;
                    dataIndex++;
                }
            }
            
            permIndex++;
        }

        // Write modified pixel data back to canvas
        ctx.putImageData(imageData, 0, 0);
        
        return canvas;
    } catch (error) {
        debugError('LSB embedding error:', error);
        throw new Error('Failed to embed data in image: ' + error.message);
    }
}

/**
 * Extracts data from an image using LSB steganography with pseudo-random pixel distribution
 * @param {HTMLCanvasElement} canvas - Canvas with the steganographic image
 * @returns {Object} Extracted data {salt, iv}
 */
export function extractDataFromImage(canvas) {
    try {
        const ctx = canvas.getContext('2d');
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const pixels = imageData.data;

        const expectedDataLength = SALT_SIZE + IV_SIZE;
        const totalBytes = HEADER_SIZE + expectedDataLength;
        const allBytes = new Uint8Array(totalBytes);
        
        // First, extract the header sequentially to read salt
        // (Header is still sequential for bootstrap)
        let dataIndex = 0;
        let bitIndex = 0;
        
        // Extract header + salt sequentially (need salt to generate permutation)
        const bootstrapBytes = HEADER_SIZE + SALT_SIZE;
        for (let i = 0; i < pixels.length && dataIndex < bootstrapBytes; i += 4) {
            for (let channel = 0; channel < 3 && dataIndex < bootstrapBytes; channel++) {
                const pixelIndex = i + channel;
                const bit = pixels[pixelIndex] & 1;
                allBytes[dataIndex] |= (bit << (7 - bitIndex));
                bitIndex++;
                if (bitIndex === 8) {
                    bitIndex = 0;
                    dataIndex++;
                }
            }
        }
        
        // Verify header
        const dataLength = bytesToNumber(allBytes.slice(0, HEADER_SIZE));
        if (dataLength !== expectedDataLength) {
            debugError(`Stego header mismatch: expected ${expectedDataLength}, got ${dataLength} (header bytes: [${allBytes[0]}, ${allBytes[1]}, ${allBytes[2]}, ${allBytes[3]}], canvas: ${canvas.width}x${canvas.height})`);
            throw new Error('Invalid data length - image may not contain valid encryption data');
        }
        
        // Extract salt from bootstrap region
        const salt = allBytes.slice(HEADER_SIZE, HEADER_SIZE + SALT_SIZE);
        
        // Now extract IV using the permutation (starts after bootstrap region)
        const totalPixels = pixels.length / 4;
        const bitsNeeded = totalBytes * 8;
        const pixelPermutation = generatePixelPermutation(salt, totalPixels, Math.ceil(bitsNeeded / 3));
        
        // Calculate where IV starts in the permutation
        const bootstrapBits = bootstrapBytes * 8;
        const permStartIndex = Math.ceil(bootstrapBits / 3);
        
        // Extract IV using permutation
        dataIndex = bootstrapBytes; // Continue from after salt
        bitIndex = 0;
        let permIndex = permStartIndex;
        
        while (dataIndex < totalBytes) {
            const pixelIndex = pixelPermutation[permIndex] * 4;
            
            for (let channel = 0; channel < 3 && dataIndex < totalBytes; channel++) {
                const channelIndex = pixelIndex + channel;
                const bit = pixels[channelIndex] & 1;
                allBytes[dataIndex] |= (bit << (7 - bitIndex));
                bitIndex++;
                if (bitIndex === 8) {
                    bitIndex = 0;
                    dataIndex++;
                }
            }
            
            permIndex++;
        }

        const iv = allBytes.slice(HEADER_SIZE + SALT_SIZE, HEADER_SIZE + SALT_SIZE + IV_SIZE);

        return { salt, iv };
    } catch (error) {
        debugError('LSB extraction error:', error);
        throw new Error('Failed to extract data from image: ' + error.message);
    }
}

/**
 * Loads an image file into a canvas
 * @param {File|Blob} imageFile - Image file to load
 * @returns {Promise<HTMLCanvasElement>} Canvas with loaded image
 */
export function loadImageToCanvas(imageFile) {
    return new Promise((resolve, reject) => {
        try {
            const img = new Image();
            const url = URL.createObjectURL(imageFile);

            img.onload = () => {
                try {
                    // Validate dimensions to prevent excessive memory allocation
                    const MAX_DIMENSION = 8192;
                    const MAX_PIXELS = 33554432; // 8192 * 4096 or equivalent
                    
                    if (img.width > MAX_DIMENSION || img.height > MAX_DIMENSION) {
                        URL.revokeObjectURL(url);
                        reject(new Error('Image dimensions exceed maximum allowed size'));
                        return;
                    }
                    
                    const totalPixels = img.width * img.height;
                    if (totalPixels > MAX_PIXELS) {
                        URL.revokeObjectURL(url);
                        reject(new Error('Image dimensions exceed maximum allowed size'));
                        return;
                    }

                    // Create canvas with image dimensions
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width;
                    canvas.height = img.height;

                    // Draw image to canvas
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);

                    // Clean up
                    URL.revokeObjectURL(url);
                    
                    resolve(canvas);
                } catch (error) {
                    URL.revokeObjectURL(url);
                    reject(new Error('Failed to draw image to canvas: ' + error.message));
                }
            };

            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Failed to load image'));
            };

            img.src = url;
        } catch (error) {
            reject(new Error('Failed to process image file: ' + error.message));
        }
    });
}

/**
 * Converts a canvas to a PNG blob
 * @param {HTMLCanvasElement} canvas - Canvas to convert
 * @param {number} quality - JPEG quality (0-1), not used for PNG
 * @returns {Promise<Blob>} PNG blob
 */
export function canvasToBlob(canvas, quality = 1.0) {
    return new Promise((resolve, reject) => {
        try {
            // Use PNG format to preserve LSB data (lossless)
            canvas.toBlob((blob) => {
                if (blob) {
                    resolve(blob);
                } else {
                    reject(new Error('Failed to create blob from canvas'));
                }
            }, 'image/png', quality);
        } catch (error) {
            reject(new Error('Failed to convert canvas to blob: ' + error.message));
        }
    });
}

/**
 * Validates if an image has enough capacity for steganography
 * @param {number} width - Image width
 * @param {number} height - Image height
 * @returns {boolean} True if image is large enough
 */
export function validateImageCapacity(width, height) {
    const totalPixels = width * height;
    const totalDataSize = HEADER_SIZE + SALT_SIZE + IV_SIZE;
    const requiredPixels = Math.ceil((totalDataSize * 8) / 3); // 3 bits per pixel (RGB)
    
    return totalPixels >= requiredPixels;
}

/**
 * Gets the required image dimensions for steganography
 * @returns {Object} {width, height, minPixels}
 */
export function getRequiredImageSize() {
    const totalDataSize = HEADER_SIZE + SALT_SIZE + IV_SIZE;
    const requiredPixels = Math.ceil((totalDataSize * 8) / 3);
    
    // Return a square image dimension (with some buffer)
    const sideLength = Math.ceil(Math.sqrt(requiredPixels * 1.5));
    
    return {
        width: sideLength,
        height: sideLength,
        minPixels: requiredPixels,
        dataBytes: totalDataSize
    };
}

/**
 * Verifies that an image is in the correct format for steganography
 * @param {File|Blob} imageFile - Image file to verify
 * @returns {Promise<boolean>} True if valid PNG
 */
export async function verifyImageFormat(imageFile) {
    try {
        // Check MIME type
        if (!imageFile.type || imageFile.type !== 'image/png') {
            return false;
        }

        // Check file signature (PNG magic bytes: 89 50 4E 47)
        const header = await imageFile.slice(0, 8).arrayBuffer();
        const bytes = new Uint8Array(header);
        
        return bytes[0] === 0x89 &&
               bytes[1] === 0x50 &&
               bytes[2] === 0x4E &&
               bytes[3] === 0x47;
    } catch (error) {
        debugError('Image format verification error:', error);
        return false;
    }
}

/**
 * Creates a test pattern in an image to verify steganography is working
 * @param {HTMLCanvasElement} canvas - Canvas to test
 * @returns {boolean} True if test passes
 */
export function testSteganography(canvas) {
    try {
        // Create test data
        const testSalt = new Uint8Array(SALT_SIZE).fill(1);
        const testIV = new Uint8Array(IV_SIZE).fill(2);

        // Embed test data
        embedDataInImage(canvas, testSalt, testIV);

        // Extract and verify
        const extracted = extractDataFromImage(canvas);
        
        return extracted.salt.every((val, idx) => val === testSalt[idx]) &&
               extracted.iv.every((val, idx) => val === testIV[idx]);
    } catch (error) {
        debugError('Steganography test failed:', error);
        return false;
    }
}
