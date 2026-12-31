# Arbitrary-precision integers

Import the type and its operations from the math package.

```pengu
import {bigint,BigInt} from "packages/math/bigint.pg";
component Exact {
    function main():void {
        const x:bigint=18446744073709551616n;
        const y=BigInt.pow(2n,100n);
        log(BigInt.text(x+y));
        log(BigInt.format(y,16));
        log(x<y);
    }
}
export {Exact}
```

Decimal integer literals use the suffix n. Use bigint operands on both
sides of +, -, *, /, % and comparisons. Division truncates toward zero.
The remainder has the sign of the dividend. Division by zero throws.
BigInt.divRem returns both quotient and remainder. BigInt.pow takes a
nonnegative bigint exponent.

BigInt.parse accepts signed decimal strings and unsigned strings with
0x, 0o or 0b prefixes. BigInt.fromNumber accepts finite integral decimal
values and cannot recover precision lost before the call. Use text or
integer literals for exact input. BigInt.text returns base ten digits.
BigInt.format accepts an int radix from 2 through 36.

Treat bigint values as immutable. Operations use ordinary Pengu arrays
of 15-bit limbs. Available memory and execution time constrain the size.
Bitwise operations, shifts and implicit conversions are unsupported.
