import { LuminaUtils } from './src/index.js';

console.log("--- REAL SDK INTEGRATION TEST ---");

try {
    const zeroAddr = LuminaUtils.getZeroAddress();
    console.log("SDK Generated Zero Address:", zeroAddr);

    const expected = "lumina1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq4fdvjl";

    console.log("Verification against expected string...");
    if (zeroAddr === expected) {
        console.log("MATCH! ✅");
    } else {
        console.log("MISMATCH! ❌ Found:", zeroAddr, "Expected:", expected);
    }

    console.log("\nTesting isZeroAddress utility...");
    const isZero = LuminaUtils.isZeroAddress(zeroAddr);
    console.log("isZeroAddress check:", isZero ? "SUCCESS ✅" : "FAILED ❌");

    if (zeroAddr === expected && isZero) {
        console.log("\nFINAL RESULT: SDK IS PERFECT! 🏆🚀");
        process.exit(0);
    } else {
        process.exit(1);
    }
} catch (err) {
    console.error("CRITICAL ERROR DURING TEST:", err);
    process.exit(1);
}
