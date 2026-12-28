# Formatting

The format package runs in the native VM, LLVM JIT and WebAssembly, including the offline Lab.

```pengu
import {NumberFormatter} from "packages/format";

component Sample {
    function main():string {
        return NumberFormatter.formatDecimal(1.25, 3);
    }
}
```

This returns `"1.250"`. The formatter rounds the exact binary64 value to the requested number of decimal places, with halfway cases rounded away from zero. It preserves the minus sign if a negative nonzero value rounds to zero. A signed zero input prints as zero. For example, `0.125` rounds to `"0.13"` at two places. The nearest binary64 value to `1.005` is slightly smaller, so it prints as `"1.00"`.

Use `formatDecimal(value, places)` for finite values and 0 to 65,536 decimal places. The runtime's normal memory and execution limits still apply. `DecimalText.format(value)` produces a short string that round-trips. The convenience functions `formatCurrency(value, prefix)` and `formatPercent(value)` add a prefix or scale by 100 and append a percent sign. They use a decimal point and no locale-specific grouping.

`StringFormatter` offers ASCII case conversion, capitalization, trimming spaces, truncation and literal replacement. `NumberFormatter.padLeft` and `padRight` accept an integer, target width and fill text. See [examples](../../../tests/format.test.pg).
