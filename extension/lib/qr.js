// Minimal QR encoder: byte mode, ECC level M, versions 1-10 (<= 213 bytes; URL is ~50).
// Own implementation (~200 lines) instead of a vendored library: only one input shape needed.

/** Reed-Solomon over GF(256): ECC codewords for a data block. */
function rsEncode(data, ecLen) {}

/** Place finder/timing/alignment/format/version patterns + data bits, try 8 masks,
 *  keep lowest penalty (ISO 18004 rules N1-N4). */
function qrMatrix(text) {} // -> boolean[][]
