import {
  readFileSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  describe,
  expect,
  it,
} from "vitest";

const root = process.cwd();

const releaseHero = readFileSync(
  join(
    root,
    "src/pages/releases/detail/components/ReleaseDetailHero.tsx",
  ),
  "utf8",
);

describe(
  "music artwork authority",
  () => {



    it(
      "keeps canonical Release detail artwork authoritative",
      () => {
        expect(
          releaseHero,
        ).toContain(
          "src={release.artworkUrl}",
        );

        expect(
          releaseHero,
        ).toContain(
          'backgroundImage: `url("${release.artworkUrl}")`',
        );
      },
    );

  },
);
