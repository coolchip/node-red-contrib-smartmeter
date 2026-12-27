'use strict';

/**
 * Reduces a result to pairs of a short OBIS code and its value:
 * { '1.8.0': 15338.5557 }. Only the usual medium/channel (1-0) and the suffix
 * 255 are removed, so different values never get the same key.
 */
function simplify(result) {
    const output = {};
    Object.keys(result).forEach((id) => {
        const values = result[id].values.map((entry) => entry.value);
        output[id.replace(/^1-0:/, '').replace(/\*255$/, '')] = values.length > 1 ? values : values[0];
    });
    return output;
}

module.exports = { simplify };
