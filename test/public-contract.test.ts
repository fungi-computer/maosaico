// @vitest-environment node

import { hangLimitMs } from "../../../tooling/repository/scripts/test-limits.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { DOMAttributes } from "react";
import ts from "typescript";
import { beforeAll, expect, expectTypeOf, it } from "vitest";
import {
  useMaosaicoItem,
  useMaosaicoLayout,
  type Frame,
  type MaosaicoItemBinding,
  type ResizeEdge,
  type SnapSide,
} from "../src/index.js";

let runtimeExports: string[] = [];
let declarationExports: string[] = [];

// Gate contention stretched this one-time built-entrypoint and TypeScript
// program setup to 7.9s; allow 20s here without widening assertion timeouts.
beforeAll(() => {
  const runtimeOutput = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      "import * as root from '@fungi.computer/maosaico'; console.log(Object.keys(root).sort().join(','));",
    ],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      timeout: hangLimitMs,
    },
  );
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    skipLibCheck: false,
    types: ["node", "react"],
  };
  const resolved = ts.resolveModuleName(
    "@fungi.computer/maosaico",
    fileURLToPath(import.meta.url),
    options,
    ts.sys,
  ).resolvedModule;
  if (!resolved) throw new Error("Maosaico public declarations were not built");
  const program = ts.createProgram([resolved.resolvedFileName], options);
  expect(ts.getPreEmitDiagnostics(program)).toEqual([]);
  const source = program.getSourceFile(resolved.resolvedFileName);
  if (!source) throw new Error("Maosaico public declarations were not loaded");
  if (!source.isDeclarationFile)
    throw new Error(
      "Maosaico public entrypoint did not resolve to declarations",
    );
  const checker = program.getTypeChecker();
  const symbol = checker.getSymbolAtLocation(source);
  if (!symbol) throw new Error("Maosaico public module has no export symbol");
  runtimeExports = runtimeOutput.trim().split(",");
  declarationExports = checker
    .getExportsOfModule(symbol)
    .map((entry) => entry.name);
});

it("keeps the state representation out of the built public entrypoint", () => {
  expect(runtimeExports).toEqual([
    "MaosaicoLayers",
    "MaosaicoRank",
    "MaosaicoRegion",
    "MaosaicoRoot",
    "applyBentoOps",
    "arrangeBento",
    "bentoFrames",
    "useLayer",
    "useMaosaicoBento",
    "useMaosaicoItem",
    "useMaosaicoLayout",
    "usePointerDrag",
  ]);
  expect(declarationExports).toContain("MaosaicoRoot");
  for (const internal of ["State", "MaosaicoState", "createMaosaicoState"])
    expect(declarationExports).not.toContain(internal);
});

it("lets a pane ask to float while the root is tiled, and nothing else changes", () => {
  type Options = NonNullable<Parameters<typeof useMaosaicoItem>[1]>;
  expectTypeOf<Options["floats"]>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<Options["participating"]>().toEqualTypeOf<boolean | undefined>();
});

it("exposes hook commands and projections without state collections", () => {
  type Layout = ReturnType<typeof useMaosaicoLayout>;
  expectTypeOf<
    ReturnType<typeof useMaosaicoItem>
  >().toEqualTypeOf<MaosaicoItemBinding>();
  expectTypeOf<MaosaicoItemBinding["props"]>().toEqualTypeOf<
    DOMAttributes<HTMLElement>
  >();
  expectTypeOf<MaosaicoItemBinding["resizeProps"]>().toEqualTypeOf<
    DOMAttributes<HTMLElement>
  >();
  expectTypeOf<MaosaicoItemBinding["resizeBy"]>().toEqualTypeOf<
    (edge: ResizeEdge, dx: number, dy: number) => void
  >();
  expectTypeOf<Layout["focus"]>().toEqualTypeOf<(id: string) => void>();
  expectTypeOf<Layout["swap"]>().toEqualTypeOf<
    (first: string, second: string) => void
  >();
  expectTypeOf<Layout["snapPreview"]>().toEqualTypeOf<{
    side: SnapSide;
    frame: Frame;
  } | null>();
  expectTypeOf<
    Extract<
      keyof Layout | keyof MaosaicoItemBinding,
      "state" | "frames" | "minima" | "participating" | "gesture" | "store"
    >
  >().toEqualTypeOf<never>();
});
