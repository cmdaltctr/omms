# Changelog

Release notes are written by [release-please](https://github.com/googleapis/release-please) from conventional commits. Each release is also on the [GitHub Releases](https://github.com/cmdaltctr/omms/releases) page.

## [7.16.1](https://github.com/cmdaltctr/omms/compare/v7.16.0...v7.16.1) (2026-12-14)


### Bug Fixes

* **claude-code:** run the Stop hook synchronously so claude -p captures ([392d302](https://github.com/cmdaltctr/omms/commit/392d302ad40d82cb6753d7875b1747018c160406))
* **claude-code:** run the Stop hook synchronously so claude -p captures ([c933a00](https://github.com/cmdaltctr/omms/commit/c933a00b658ba820a6b1e3bbadaba562f78d728f))

## [7.16.0](https://github.com/cmdaltctr/omms/compare/v7.15.0...v7.16.0) (2026-12-14)


### Features

* add user preferences core, store and learning services ([83bb874](https://github.com/cmdaltctr/omms/commit/83bb8745d72ff99e3aa5982aa114bc3e1f44fb22))
* learn and inject user preferences across hosts ([c3d527d](https://github.com/cmdaltctr/omms/commit/c3d527db81090a4801193b4a2cd18ed7f13a6f33))
* learn and inject user preferences across hosts ([59cd667](https://github.com/cmdaltctr/omms/commit/59cd66797c53bad2fb829886f935148c77a66096))
* wire user preferences into hosts, web, CLI and memory spaces ([4a7e653](https://github.com/cmdaltctr/omms/commit/4a7e6532e7af6af6a03ed32bdd5dd22d0271e315))


### Bug Fixes

* address second user preferences review round ([42c3686](https://github.com/cmdaltctr/omms/commit/42c36861db77599a851b1505d9d5638e5f8baf90))
* address user preferences pull request review and Windows paths ([5d59cf7](https://github.com/cmdaltctr/omms/commit/5d59cf758a5f178af918d72346ebb7685fda4cb6))
* address user preferences review findings ([14e9f94](https://github.com/cmdaltctr/omms/commit/14e9f94b275b421c5d6180baae48e395353cba15))

## [7.15.0](https://github.com/cmdaltctr/omms/compare/v7.14.0...v7.15.0) (2026-12-05)


### Features

* **skills:** restore every archived skill with Restore all ([5eea812](https://github.com/cmdaltctr/omms/commit/5eea8121b30d67464102d2baf123e793d15d2f45))


### Bug Fixes

* **skills:** address review on PR 349 ([e09980e](https://github.com/cmdaltctr/omms/commit/e09980ebd561ac8164cb5ec970dce1d6d9908020))
* **skills:** keep history, locks and modes when a skill folder moves ([592cbec](https://github.com/cmdaltctr/omms/commit/592cbec1e0d6761999584e5241cbd184493a7a1f))
* **skills:** keep skill history when folders move, and add Restore all ([3deb355](https://github.com/cmdaltctr/omms/commit/3deb355015c0b75c38cb22cfbc45c0f46582d24f))

## [7.14.0](https://github.com/cmdaltctr/omms/compare/v7.13.0...v7.14.0) (2026-12-04)


### Features

* **antigravity:** add MCP tools, visible recall, notices, compaction restore, and subagent memory ([a5f9b66](https://github.com/cmdaltctr/omms/commit/a5f9b66912ae6683ccb1fbbb5ecd8a7b68721736))
* **antigravity:** add MCP tools, visible recall, notices, compaction restore, and subagent memory ([0a85174](https://github.com/cmdaltctr/omms/commit/0a85174ce2222647feca44c6ac3fa689c5542344))


### Bug Fixes

* **antigravity:** address PR review findings for MCP streaming, roots ordering, compaction restore, and docs ([330b620](https://github.com/cmdaltctr/omms/commit/330b620cdc73413bc9384716b36fe69adf03c782))
* **antigravity:** preserve child timeout and spawn errors in MCP server ([e0e4105](https://github.com/cmdaltctr/omms/commit/e0e410504fd26a2ce044d2be481a060b36a7518f))

## [7.13.0](https://github.com/cmdaltctr/omms/compare/v7.12.0...v7.13.0) (2026-12-03)


### Features

* archive all and auto archive dialogs on the skills page ([e94a6ec](https://github.com/cmdaltctr/omms/commit/e94a6ec92f8c80915bdd631274d999043acb7810))
* archive all, auto archive and locks across page, terminal and agent tool ([671f5d4](https://github.com/cmdaltctr/omms/commit/671f5d40281e3e78d0631d0bdd6f717e0c46c0a7))
* bulk archive follows the skills page activity range ([338e2c7](https://github.com/cmdaltctr/omms/commit/338e2c7baf9bf4e46d5bf110dd1722603ad7fa28))
* grouped skill archive, skill locks and skill grouping ([c218fc1](https://github.com/cmdaltctr/omms/commit/c218fc15916c12d95cb3aa8551a7d32d227d34e0))
* Most used skills, locks, Archive all and Auto archive ([49631b6](https://github.com/cmdaltctr/omms/commit/49631b66b203c422c3c14cfcdba86c3475be3073))


### Bug Fixes

* address CodeRabbit review on PR 341 ([46d10c4](https://github.com/cmdaltctr/omms/commit/46d10c438883d4b9306126c92045d6a6d7dd797b))
* address second CodeRabbit review on PR 341 ([b4753f8](https://github.com/cmdaltctr/omms/commit/b4753f87a8ab8d43d4b78bdbb9c7ca48774c1538))
* give the bulk archive info buttons distinct names ([68bf989](https://github.com/cmdaltctr/omms/commit/68bf9894db690bdc92a66eda0281d3f9e938fa51))
* keep Auto archive edits, guard lock pruning and tell agents the group format ([90279d5](https://github.com/cmdaltctr/omms/commit/90279d5fb39e7aae36c0c245bf3a7aad841f23dc))
* re-read locks before each bulk move, refuse only a taken group, give busy controls a reason ([11781c6](https://github.com/cmdaltctr/omms/commit/11781c6bb88224d3e6cfdf77f83bfffa35f123e5)), closes [#342](https://github.com/cmdaltctr/omms/issues/342) [#343](https://github.com/cmdaltctr/omms/issues/343) [#344](https://github.com/cmdaltctr/omms/issues/344)


### Documentation

* sort docs into folders and tidy repo root ([3588625](https://github.com/cmdaltctr/omms/commit/3588625a2fcb9a70efdcc4aa4f556356adf8b72a))
* sort docs into folders and tidy repo root ([ce20d68](https://github.com/cmdaltctr/omms/commit/ce20d682a712099dee8b11dc618355308f31f24f))

## [7.12.0](https://github.com/cmdaltctr/omms/compare/v7.11.1...v7.12.0) (2026-12-03)


### Features

* promote profile workflows into 4-part loop-ready skills ([1fe88a7](https://github.com/cmdaltctr/omms/commit/1fe88a7ccb168df0846e0f3d5f0ae85d2adc5cb6))


### Bug Fixes

* address third-round Devin Review findings on workflow-to-loop-skills ([815e4f1](https://github.com/cmdaltctr/omms/commit/815e4f17f7e6feb922f046e2a02fdc0323a98c4f))
* keep workflow id out of skill-learning imports and redact refined replies ([c5d56fc](https://github.com/cmdaltctr/omms/commit/c5d56fcbf64fae5c554f44cd34f2dbdd8414649e))

## [7.11.1](https://github.com/cmdaltctr/omms/compare/v7.11.0...v7.11.1) (2026-12-03)


### Bug Fixes

* keep login item across self-restarts and speed up handoff takeover ([63a7003](https://github.com/cmdaltctr/omms/commit/63a7003fafcd65b385b975e48e8ea60b13317fe9))
* keep login item across self-restarts and speed up handoff takeover ([7704b92](https://github.com/cmdaltctr/omms/commit/7704b92172312684051937db1b5d3e0708468314))

## [7.11.0](https://github.com/cmdaltctr/omms/compare/v7.10.0...v7.11.0) (2026-12-03)


### Features

* add Skills page charts, section chips, search, bulk decisions and skill archive ([35dadef](https://github.com/cmdaltctr/omms/commit/35dadef5d299555129079f8666437bac77e393aa))
* add Skills page charts, section chips, search, bulk decisions and skill archive ([ce20405](https://github.com/cmdaltctr/omms/commit/ce204051895db87f90ccbc0022c02b654444d18c))


### Bug Fixes

* address second-pass archive nested-symlink, card error and RTL findings ([07e88c6](https://github.com/cmdaltctr/omms/commit/07e88c694d8e88015c85ee125b3a387fdb6ac973))
* harden skill archive safety checks and Skills UI accessibility ([a1f8169](https://github.com/cmdaltctr/omms/commit/a1f816956641f23cd99c2796a1f4ca9c8cc69b8c))

## [7.10.0](https://github.com/cmdaltctr/omms/compare/v7.9.0...v7.10.0) (2026-12-02)


### Features

* add reranker score cutoff, suggestion and capture token usage ([4a4b64f](https://github.com/cmdaltctr/omms/commit/4a4b64f75f674440b43873eed8a33c7aea018f43))
* add reranker score cutoff, suggestion and capture token usage ([0e44109](https://github.com/cmdaltctr/omms/commit/0e441092e0236c5324f3130ab786f3b29f21504d))


### Bug Fixes

* address PR review findings on reranker cutoff and capture usage ([8cfb85f](https://github.com/cmdaltctr/omms/commit/8cfb85f833af840a57a1951928bbd909bf061e7f))
* treat nested temp folder inside home as temporary in map suggestions ([354e61e](https://github.com/cmdaltctr/omms/commit/354e61ea09c1c32087dd77aebb0404530c1cbebf))

## [7.9.0](https://github.com/cmdaltctr/omms/compare/v7.8.0...v7.9.0) (2026-12-01)


### Features

* add Antigravity CLI status-line indicator and setup wiring ([a559a05](https://github.com/cmdaltctr/omms/commit/a559a058d26eae4be7b462535d7fa1c9b6c8a662))
* add Antigravity CLI status-line indicator and setup wiring ([3319b99](https://github.com/cmdaltctr/omms/commit/3319b99263fef0a7807cbf0d455d9a743e27ea42))


### Bug Fixes

* escape POSIX status-line launcher path and isolate NO_COLOR in test ([ee3909b](https://github.com/cmdaltctr/omms/commit/ee3909b9b422aa7b57dae44680b6d1cedbc72f4a))

## [7.8.0](https://github.com/cmdaltctr/omms/compare/v7.7.0...v7.8.0) (2026-11-30)


### Features

* add true smart resolve and paged directory map lists ([ebd7745](https://github.com/cmdaltctr/omms/commit/ebd77459967a215a4b615e3b75e0125e75484f3e))
* add true smart resolve and paged directory map lists ([91359ef](https://github.com/cmdaltctr/omms/commit/91359efba5574c7c6a9fd361378bb8ca010e346e))


### Bug Fixes

* address CodeRabbit review findings on smart resolve and directory paging ([7aa1ba0](https://github.com/cmdaltctr/omms/commit/7aa1ba0a55fc06587e5cfaff4747c308fc439a90))

## [7.7.0](https://github.com/cmdaltctr/omms/compare/v7.6.0...v7.7.0) (2026-11-30)


### Features

* harden security, fix cross-host bugs, and add three-surface Antigravity import ([28a4c0b](https://github.com/cmdaltctr/omms/commit/28a4c0bd532174bff362fe983494ba23c68068a5))
* harden security, fix cross-host bugs, and add three-surface Antigravity import ([5c505f4](https://github.com/cmdaltctr/omms/commit/5c505f4077b510c04321fa404db96e78b529fd55))


### Bug Fixes

* drop stale capture attempt writes across memory space switches ([e7725a8](https://github.com/cmdaltctr/omms/commit/e7725a8c9f278a856658ca9ca3c33573ec3297c5))
* resolve Windows CI failures in shell-free shims, killTree, and test isolation ([577074d](https://github.com/cmdaltctr/omms/commit/577074d8503dd7f2331e86e0e3b5210f1f09aa63))

## [7.6.0](https://github.com/cmdaltctr/omms/compare/v7.5.0...v7.6.0) (2026-11-29)


### Features

* add Antigravity as the fourth host ([72c8847](https://github.com/cmdaltctr/omms/commit/72c88479e0e4e12a0292bffb7c65a345069f4a83))
* add Antigravity as the fourth host ([8079a71](https://github.com/cmdaltctr/omms/commit/8079a712a33676210781f23d44810bfc9bbb5aba))


### Bug Fixes

* allow every registered host in one grouped import ([5a617dd](https://github.com/cmdaltctr/omms/commit/5a617dd80c52168de2ff77fccbd6e6bb1435ab52))


### Documentation

* add ADR-055 and name Antigravity in docs and UI text ([daf3ff6](https://github.com/cmdaltctr/omms/commit/daf3ff6c970870f16a06f9e396b998d157500c4c))

## [7.5.0](https://github.com/cmdaltctr/omms/compare/v7.4.0...v7.5.0) (2026-11-27)


### Features

* confirm every settings save and job action before sending ([ac6ae4c](https://github.com/cmdaltctr/omms/commit/ac6ae4c64fa5fb5b66eabf19748a6ac0d24b4e79))
* confirm every settings save and job action before sending ([d23be9b](https://github.com/cmdaltctr/omms/commit/d23be9b8079a4ef29205415dc498e0897b5bba4e))


### Bug Fixes

* address review findings on settings confirm dialogs ([971469e](https://github.com/cmdaltctr/omms/commit/971469e55da87b99cb52728400fa93e5257c7420))

## [7.4.0](https://github.com/cmdaltctr/omms/compare/v7.3.2...v7.4.0) (2026-11-27)


### Features

* confirm memorisation settings saves before sending ([e2b39d1](https://github.com/cmdaltctr/omms/commit/e2b39d1deb1b562e92fb343bc71d52dc750015aa))
* render memorisations as Markdown notes with length presets ([03154eb](https://github.com/cmdaltctr/omms/commit/03154eb25f5b7561801e7b95be8492fe8bf0f15f))
* render memorisations as Markdown notes with length presets ([ca0576e](https://github.com/cmdaltctr/omms/commit/ca0576e602d3110998327468bac460eba96e9846))


### Bug Fixes

* address review findings on memorisation presets ([2ccb8fc](https://github.com/cmdaltctr/omms/commit/2ccb8fc4baa31c852f068c755c331ab7bf0c35e0))

## [7.3.2](https://github.com/cmdaltctr/omms/compare/v7.3.1...v7.3.2) (2026-11-23)


### Bug Fixes

* close two file-lock races and record TDR-093/094 ([b941ab3](https://github.com/cmdaltctr/omms/commit/b941ab31b24e6b837e50f79d680e8d42baf4ded4))
* never delete a registry lock that replaced the stale one ([f801d4f](https://github.com/cmdaltctr/omms/commit/f801d4fb6f8785403ef2074e669c9687d5359ac2))
* never take over a start lock that another caller is still writing ([d27f84a](https://github.com/cmdaltctr/omms/commit/d27f84a410a1403cd5d8988cc4572276dace11b7))
* retry the spaces registry lock on Windows busy errors ([26d7355](https://github.com/cmdaltctr/omms/commit/26d73554e5e50d425e00575da598a4bd80f88aea)), closes [#307](https://github.com/cmdaltctr/omms/issues/307)

## [7.3.1](https://github.com/cmdaltctr/omms/compare/v7.3.0...v7.3.1) (2026-11-21)


### Bug Fixes

* show the newest turns first on the Memories page ([1c4851f](https://github.com/cmdaltctr/omms/commit/1c4851f50ff872c75ca98984c97b7b7ebb6a29f1))
* show the newest turns first on the Memories page ([6c75e9d](https://github.com/cmdaltctr/omms/commit/6c75e9ded592ffc27721af9835aab98bd1c1fca3))

## [7.3.0](https://github.com/cmdaltctr/omms/compare/v7.2.0...v7.3.0) (2026-11-20)


### Features

* AI Cleanup remembers checked memories and opens with nothing ticked ([3e4a4f3](https://github.com/cmdaltctr/omms/commit/3e4a4f3a7e521a9c0ea42de3f04ded7baf2099e0))
* AI Cleanup remembers checked memories and opens with nothing ticked ([2dbfba0](https://github.com/cmdaltctr/omms/commit/2dbfba0fbeba4fe91f256fd8c8190f03228f2687))


### Bug Fixes

* address review findings on AI Cleanup checked marks ([8d35a56](https://github.com/cmdaltctr/omms/commit/8d35a5644daf0f035acf0f145942806e265b18fd))

## [7.2.0](https://github.com/cmdaltctr/omms/compare/v7.1.2...v7.2.0) (2026-11-20)


### Features

* set the external API model's reasoning level, and let OpenRouter choose the provider ([094e3a4](https://github.com/cmdaltctr/omms/commit/094e3a4be114a5e685c7fa096e29d759ceda2b2a))
* set the external API model's reasoning level, and let OpenRouter choose the provider ([33e44d0](https://github.com/cmdaltctr/omms/commit/33e44d0792401255f60e130bc18c079111a28eb2))


### Bug Fixes

* address review findings on the reasoning level and OpenRouter routing ([ff5d9d6](https://github.com/cmdaltctr/omms/commit/ff5d9d64567c71186f4d5ee39affa1c7f6d594e4))
* confirm before a reasoning level replaces a hand-written config value ([ddb65dc](https://github.com/cmdaltctr/omms/commit/ddb65dc52ebe21de87953adb1675094bdb633eb6))

## [7.1.2](https://github.com/cmdaltctr/omms/compare/v7.1.1...v7.1.2) (2026-11-20)


### Bug Fixes

* a forced profile re-analysis clears leftover learned records ([e3976a3](https://github.com/cmdaltctr/omms/commit/e3976a3fd6637428f1b969309f8c8c7212794740))
* check saved profile batches across every profile ([3050ba1](https://github.com/cmdaltctr/omms/commit/3050ba14d495bb8526706a78844658ccd89b0ab4))
* never learn a profile batch twice; show AI Cleanup selections first ([f8c052e](https://github.com/cmdaltctr/omms/commit/f8c052e1620ad80a8486585f4e8f65d8cab294d7))
* never learn a saved profile batch twice, even after a restart ([7f6fb35](https://github.com/cmdaltctr/omms/commit/7f6fb3575fadc3e2dc68b69d5bd9a1dddf98c753))
* show AI Cleanup's selected items first ([11b026b](https://github.com/cmdaltctr/omms/commit/11b026b0f0b1538286cf5263dd2fdaa6cca60a0f))

## [7.1.1](https://github.com/cmdaltctr/omms/compare/v7.1.0...v7.1.1) (2026-11-20)


### Bug Fixes

* compare the caller's full version on step-aside ([e902c8c](https://github.com/cmdaltctr/omms/commit/e902c8cc560c81bc9f69c5f5e0502580d2209936)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* confirming an older Claude Code profile notice no longer clears a newer one ([58918ab](https://github.com/cmdaltctr/omms/commit/58918abc37a1fa1a3ead07065a6441e14ab4af50)), closes [#294](https://github.com/cmdaltctr/omms/issues/294)
* keep a committed password clear when its log line fails ([c6112f0](https://github.com/cmdaltctr/omms/commit/c6112f0392dbe39b1e425bb4d208c36da21f1020))
* keep a newer learning settings snapshot after a failed reload ([1cf89aa](https://github.com/cmdaltctr/omms/commit/1cf89aa23c2eaa7f16722c3de541e9efc9a17652))
* keep a prompt when deleting its linked memory fails ([356ef4c](https://github.com/cmdaltctr/omms/commit/356ef4cbef851fff1ceaaabd0d8aa87cdd65b09e)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* keep confirmed learning settings on a failed reload and explain disabled buttons ([452aa2a](https://github.com/cmdaltctr/omms/commit/452aa2a4cca3a6e22552c0bf046273facd024c42)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* keep Directory maps and retry-queue settings accurate ([845ae8d](https://github.com/cmdaltctr/omms/commit/845ae8dcdfe36bbc64ae8b3123bca909ef03705c)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* keep OpenCode notice order when a toast fails ([d2c43d3](https://github.com/cmdaltctr/omms/commit/d2c43d3a7b6564b58554f731b05a745cda96e4c9))
* keep OpenCode notices until the TUI shows them, and retry failed claims ([b5e9651](https://github.com/cmdaltctr/omms/commit/b5e965186f31734192bb7ce668a987907fc35ee9)), closes [#293](https://github.com/cmdaltctr/omms/issues/293)
* low-score findings from the [#292](https://github.com/cmdaltctr/omms/issues/292) review ([5ff7e35](https://github.com/cmdaltctr/omms/commit/5ff7e350bbcafc132dc4627b3a216ea691f88963))
* make profile learning fallback, marking and validation robust ([ef76e6b](https://github.com/cmdaltctr/omms/commit/ef76e6b9d47cdcfdfa1d72a0223500a7bccfeabb)), closes [#294](https://github.com/cmdaltctr/omms/issues/294)
* merge memory edits under the write lock and count only real deletes ([326e040](https://github.com/cmdaltctr/omms/commit/326e04010bdd3eb373d12851634c0c4e540a52c0)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* never embed while holding the memory write lock ([98325e6](https://github.com/cmdaltctr/omms/commit/98325e635893dac6ca71eb567118762b92bc999e))
* refuse a profile item index that is not a whole number ([dd84663](https://github.com/cmdaltctr/omms/commit/dd8466312c8ef818c09a0db91a921c78c550ec88)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* report a committed password clear when the key file cannot be removed ([3049bc8](https://github.com/cmdaltctr/omms/commit/3049bc8fd0a3da1f987a2145fa6c6d5c5982a33e)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)
* retry a failed post-save mark before learning a new batch ([a13df4f](https://github.com/cmdaltctr/omms/commit/a13df4f667149104cf2db2912b6562ed42d98c35))
* skip the retry-queue clear when its cutoff cannot be read ([fa32efa](https://github.com/cmdaltctr/omms/commit/fa32efa35783e43060a7c337440317027cb26e0f))
* tighten web app port takeover ([dfa1834](https://github.com/cmdaltctr/omms/commit/dfa18344dbf4d7025fa00815b32cf8e87ff2bfff)), closes [#295](https://github.com/cmdaltctr/omms/issues/295)

## [7.1.0](https://github.com/cmdaltctr/omms/compare/v7.0.1...v7.1.0) (2026-11-19)


### Features

* add one profile learning pass for every host ([e245bc7](https://github.com/cmdaltctr/omms/commit/e245bc7417b02750fd50c17e050aa3974a9552b2))
* add profile learning settings ([9ba6055](https://github.com/cmdaltctr/omms/commit/9ba6055e49b7df3278a3cf0153c96459638f7571))
* add the profile learning table to the shared memory page ([4fb4bf0](https://github.com/cmdaltctr/omms/commit/4fb4bf0bf7b8b884a5a118fc573079c4bb12ff8a))
* claim profile learning batches so two runs never take the same prompts ([32d8654](https://github.com/cmdaltctr/omms/commit/32d86542c676af4f5561ffd60fb6a799fb9cf36c))
* give memory cards one fixed folded height ([75aa6a5](https://github.com/cmdaltctr/omms/commit/75aa6a58e1b60e641f73ed2274783fb207f10f4b))
* record Pi prompts and run Pi profile learning through the shared pass ([b7597d3](https://github.com/cmdaltctr/omms/commit/b7597d317f479c48f3bf4d92829f6821e811b5fd))
* run Claude Code profile learning through the shared pass and show its notice ([82632d9](https://github.com/cmdaltctr/omms/commit/82632d9d95a36e4577deceebc020ed81e4f7d711))
* run OpenCode profile learning through the shared pass ([6f4dbb8](https://github.com/cmdaltctr/omms/commit/6f4dbb8f3e523bc267123d8cde022fb4bd056f15))
* show Settings one section at a time with OMRS-style chips ([864138a](https://github.com/cmdaltctr/omms/commit/864138a05db9df7f22f76531f80f3ab6053b5c27))


### Bug Fixes

* answer a failed memory add with an error ([40f5033](https://github.com/cmdaltctr/omms/commit/40f5033e4db57e1177c6d51933a1159dd290af14))
* build a valid request URL for an IPv6 web host under Node ([68b2144](https://github.com/cmdaltctr/omms/commit/68b21448ed37ee5beede74bf12df9d62fa6ff5a9))
* catch shutdown errors in the web step-aside timer ([be53a76](https://github.com/cmdaltctr/omms/commit/be53a76add5e295bb85dc1fc927d9da921ec6435))
* clear the takeover failure count when the owner answers ([3c1e690](https://github.com/cmdaltctr/omms/commit/3c1e690c5cc4240cc57cfe017fc599dabdeadf60))
* give each profile model attempt its own time limit so a slow host model falls back ([584aecc](https://github.com/cmdaltctr/omms/commit/584aeccbe581b2310829da0ec5d967abaf4315b3))
* give up OpenCode's provider list re-read after 10 seconds ([c628b01](https://github.com/cmdaltctr/omms/commit/c628b013edb3003a8bb3cf93c0ff987264b84325))
* hide the Profiles settings chip when there is only one profile ([e64f069](https://github.com/cmdaltctr/omms/commit/e64f069ee5f656249f06ab80811f7e1723626e19))
* keep a saved profile pass saved when its notice throws ([aab859c](https://github.com/cmdaltctr/omms/commit/aab859c80aed3f096af48d69ef3fc608668597b8))
* keep display fields when memories move or copy between spaces ([3f2501e](https://github.com/cmdaltctr/omms/commit/3f2501e0d74355b5930fccd271ae932c74693e7a))
* keep live-capture rows that have no source type ([02a403c](https://github.com/cmdaltctr/omms/commit/02a403c74267d2e10e6675784969098a90c2ed17))
* keep OpenCode notices sent before the TUI listens ([79da022](https://github.com/cmdaltctr/omms/commit/79da0223161ced3df4fceca4b3672225847a4228))
* keep OpenCode prompts that capture skips for profile learning ([62d5b0c](https://github.com/cmdaltctr/omms/commit/62d5b0c6a4b8c3a9bf819638827ae4b2798ab9cc))
* keep settings keys under the row name in right-to-left pages ([0c240ee](https://github.com/cmdaltctr/omms/commit/0c240ee5eb33c31a87651e7ce31f67c156ce7554))
* keep space backup copies passing libSQL's integrity check ([0cd521c](https://github.com/cmdaltctr/omms/commit/0cd521c484f9d7a27891d0abdb805a95f709b41d))
* keep the local token out of the page for network callers without a browser password ([de8e8a9](https://github.com/cmdaltctr/omms/commit/de8e8a9a54785f72933619e8398980ca74f33912))
* let a newer copy replace a web app updated in place ([42fb290](https://github.com/cmdaltctr/omms/commit/42fb2900ee139e17a478b84cf95a0b7fefc5c75e))
* let profile learning dropdowns show their whole label ([625e2b7](https://github.com/cmdaltctr/omms/commit/625e2b71378f4fdfe0841cb8ddd3edce3e94d70b))
* load the Pi prompt store only when Pi first records a prompt ([2669016](https://github.com/cmdaltctr/omms/commit/2669016743d8a4bab9e90496b9db1503d8befbdb))
* match history import ids exactly in the duplicate check ([4dc6fe3](https://github.com/cmdaltctr/omms/commit/4dc6fe3cd08df879c505c957d1129e257ed271cc))
* never write model reasons from the check of older items to the log ([603811d](https://github.com/cmdaltctr/omms/commit/603811d3b60b6337df05eeec4429cd078c789935))
* notice a memory space switch that lands while config loads ([c4bf245](https://github.com/cmdaltctr/omms/commit/c4bf245098d291eec23feb3b842e12783bbaf250))
* re-read OpenCode's provider list before falling back ([72c49d9](https://github.com/cmdaltctr/omms/commit/72c49d903b010ebde0a6202423d8d426fa628009))
* re-read OpenCode's provider list for backfill and Run now ([516a5c8](https://github.com/cmdaltctr/omms/commit/516a5c80b007f6e9908b177d7e308ba105af4460))
* re-read OpenCode's provider list in history imports ([41ae1d2](https://github.com/cmdaltctr/omms/commit/41ae1d2033b5fd80c37ee21ee397e222bb4ff6bd))
* refuse profile item edits made from an older profile version ([59eaaf6](https://github.com/cmdaltctr/omms/commit/59eaaf6271e55a3009f4e4518226f9f2ad86338f))
* route memory and prompt items by exactly one id segment ([30d51f3](https://github.com/cmdaltctr/omms/commit/30d51f3430ac59865d93013642d83fd6987fa67d))
* save the pin flag on a plain memory insert ([f99721f](https://github.com/cmdaltctr/omms/commit/f99721f2f4dae03a15018f8f3c9251b70ce4be80))
* shorten the model input label so the dropdown shows it in full ([6cb5ee5](https://github.com/cmdaltctr/omms/commit/6cb5ee5b2277ed9bcb49d27c2601fc0f6a430ce8))
* show OpenCode capture, startup and import notices on screen ([2effd97](https://github.com/cmdaltctr/omms/commit/2effd97afc8f9c84ef4e8288d08cc702350e0c11))
* show the OpenCode profile learning notice on screen ([c3c0055](https://github.com/cmdaltctr/omms/commit/c3c00559873ea60e22cf11b6cc46248536691aa4))
* show the server's reason when learning settings fail to save ([34f4719](https://github.com/cmdaltctr/omms/commit/34f4719063ae7314b21c913d4a0cc2b49102a2b0))
* stop Pi notices throwing after the session is replaced or reloaded ([675bf7b](https://github.com/cmdaltctr/omms/commit/675bf7b405f9f91dce501694ec7c706d28a55ad6))
* wait for a running install before the fallback web restart ([ac9fdae](https://github.com/cmdaltctr/omms/commit/ac9fdae8c5fa9dca2c3a851ed402c305c214864d))

## [7.0.1](https://github.com/cmdaltctr/omms/compare/v7.0.0...v7.0.1) (2026-11-17)


### Bug Fixes

* tidy the web UI and stop the OpenCode model list creating OpenCode files ([355a8cc](https://github.com/cmdaltctr/omms/commit/355a8cc22fc6cdeae9b0b028b3a6e727e8a70987))

## [7.0.0](https://github.com/cmdaltctr/omms/compare/v6.5.0...v7.0.0) (2026-11-17)


### ⚠ BREAKING CHANGES

* automatic deletion of old memories is now off until you turn it on with the Memory cleanup card (`autoDeleteOldMemories`). `autoCleanupEnabled` is ignored. OpenCode users who relied on automatic deletion must turn it on again; see docs/upgrading.md.

### Features

* add setup and doctor commands and clearer first-run notices ([8fb5b4e](https://github.com/cmdaltctr/omms/commit/8fb5b4e4da5eb37e1da14c7b962c780a1b6c5473))
* import past chats with one button and a readiness checklist ([ee9fd14](https://github.com/cmdaltctr/omms/commit/ee9fd1485153c1b8f2f7badddca7810522872cd7))
* make settings plain and automatic memory deletion opt-in ([6d99583](https://github.com/cmdaltctr/omms/commit/6d99583a9962c0295d8855b18b4cc1e04a2f36d1))
* remove the retired autoCleanupEnabled key ([530325b](https://github.com/cmdaltctr/omms/commit/530325b561342ebc29880e68f85052a751ad2e75))


### Bug Fixes

* keep a memory's pin when you edit it in the web app ([c394180](https://github.com/cmdaltctr/omms/commit/c394180cf7348845e5979fbb07f4cf7559f82043))
* keep one web app when an update restarts inside launchd's throttle ([764c1f9](https://github.com/cmdaltctr/omms/commit/764c1f98eeb24ca853ce41fc97371fe7ead3af50))
* run one global update at a time and repair a half-written install ([2a9cc5c](https://github.com/cmdaltctr/omms/commit/2a9cc5c7978d93fcecd85a97eab36e786d041da4))
* stop tests from running a real global npm install ([aedcd4f](https://github.com/cmdaltctr/omms/commit/aedcd4faee58d7db55bab0440b596e518aaeaf02))


### Documentation

* **openspec:** record the update-lock-and-watchdog live check ([8c8dfe4](https://github.com/cmdaltctr/omms/commit/8c8dfe465c5b23993ce5b7c34cd520ddb197074c))

## [6.5.0](https://github.com/cmdaltctr/omms/compare/v6.4.0...v6.5.0) (2026-11-14)


### Features

* filter memorisations by label with AND and OR ([#286](https://github.com/cmdaltctr/omms/issues/286)) ([30b3c19](https://github.com/cmdaltctr/omms/commit/30b3c19e705b6dab827d97af118d2c47e2716852))

## [6.4.0](https://github.com/cmdaltctr/omms/compare/v6.3.0...v6.4.0) (2026-11-13)


### Features

* **web:** recall by comma-separated labels and halve the recall box on desktop ([6a090a2](https://github.com/cmdaltctr/omms/commit/6a090a22804652de19794a19836c435e978b570a))
* **web:** recall by comma-separated labels; show six OpenRouter providers and scroll the rest ([615cebc](https://github.com/cmdaltctr/omms/commit/615cebc6d006a2f0db643430e4723351e24e36c3))
* **web:** show six OpenRouter providers and scroll the rest ([0968afc](https://github.com/cmdaltctr/omms/commit/0968afcbda62d6362fd1cd3486ed7a6245cb3a79))


### Bug Fixes

* **web:** read label: next to a comma, split on Chinese and Arabic commas, re-measure taller provider rows ([f957598](https://github.com/cmdaltctr/omms/commit/f957598842c78a78214f5eded48ee15358fa6be6))


### Documentation

* **openspec:** note label: after a comma and native commas in the recall spec ([0b241b4](https://github.com/cmdaltctr/omms/commit/0b241b4c5efde96e7f1f237dd9e872342f8de07f))

## [6.3.0](https://github.com/cmdaltctr/omms/compare/v6.2.0...v6.3.0) (2026-11-13)


### Features

* show OpenRouter provider prices and suggest model IDs ([4de7dc7](https://github.com/cmdaltctr/omms/commit/4de7dc74780722255a522620e85262db51b7d733))
* show OpenRouter provider prices and suggest model IDs ([7e86685](https://github.com/cmdaltctr/omms/commit/7e86685c0458a77623469e895448f877119f8119))


### Bug Fixes

* drop CONFIG from external API tests and warn when a settings reload fails ([e2e6fc3](https://github.com/cmdaltctr/omms/commit/e2e6fc3adf7974d5e093200ac6f05e99c32ea3f8)), closes [#280](https://github.com/cmdaltctr/omms/issues/280) [#281](https://github.com/cmdaltctr/omms/issues/281)
* load the real config in testExternalApi only when none is passed ([a0412a5](https://github.com/cmdaltctr/omms/commit/a0412a5ee73f28076fa770e379ddf7fce2507373))

## [6.2.0](https://github.com/cmdaltctr/omms/compare/v6.1.2...v6.2.0) (2026-11-13)


### Features

* add OpenRouter preset and provider routing to External API settings ([77645df](https://github.com/cmdaltctr/omms/commit/77645df91b475db59f28bef43651892669bd5ebe))


### Bug Fixes

* cap the OpenRouter provider list at half the card width ([fb506cf](https://github.com/cmdaltctr/omms/commit/fb506cfa18c49e2ec7e436fa83583e3376505988))
* do not mark routing edits made during a pending save as saved ([575b01d](https://github.com/cmdaltctr/omms/commit/575b01d0f510bc79bab9d60ba30ed6d8a9922a4f))

## [6.1.2](https://github.com/cmdaltctr/omms/compare/v6.1.1...v6.1.2) (2026-11-12)


### Bug Fixes

* guard memory tagging runs against key leaks, overlap and space switches ([af3e8d7](https://github.com/cmdaltctr/omms/commit/af3e8d7fd4b9240c4c6e68cec02a5f86837a166e))
* keep the tagging failure across a language change and redact keys in provider errors ([d8081b4](https://github.com/cmdaltctr/omms/commit/d8081b4cf98e0a4b70392d5d3feb7c34dde89532))
* report failed memory tagging runs with the reason ([4168f9e](https://github.com/cmdaltctr/omms/commit/4168f9e3ad98939578ae6b0e6ea5c4560019b392))
* report failed memory tagging runs with the reason ([4e6cf8e](https://github.com/cmdaltctr/omms/commit/4e6cf8eb2f3b50310ed1b84c21f74fad60e761d7))

## [6.1.1](https://github.com/cmdaltctr/omms/compare/v6.1.0...v6.1.1) (2026-11-12)


### Bug Fixes

* keep the similarity threshold when memorisation recall is reranked ([d3d7a72](https://github.com/cmdaltctr/omms/commit/d3d7a724888840d449636117ed76b188d8052f01))
* keep the similarity threshold when memorisation recall is reranked ([acec30d](https://github.com/cmdaltctr/omms/commit/acec30d70a23ca19220b9e1e9952c3d0eac6a88e))

## [6.1.0](https://github.com/cmdaltctr/omms/compare/v6.0.2...v6.1.0) (2026-11-12)


### Features

* memorisations belong to the memory space ([4554a65](https://github.com/cmdaltctr/omms/commit/4554a6504b31c5f5c46e86f967e62aef28675e53))
* memorisations belong to the memory space ([35c1a97](https://github.com/cmdaltctr/omms/commit/35c1a97649d4ad1044bf272c9d1e316ff4a37448))


### Bug Fixes

* use the shared Checkbox for the memorisation rerank switch ([dd4b1f6](https://github.com/cmdaltctr/omms/commit/dd4b1f64b743e740cbbd3a6a8d5c8d397bd1d411))

## [6.0.2](https://github.com/cmdaltctr/omms/compare/v6.0.1...v6.0.2) (2026-11-12)


### Bug Fixes

* check the V2 plugin setup export in the package smoke test ([2ddeab5](https://github.com/cmdaltctr/omms/commit/2ddeab5f771816461efe64c2721da853da7bec7a))
* check the V2 plugin setup export in the package smoke test ([c7a39d7](https://github.com/cmdaltctr/omms/commit/c7a39d775f82f021f1e50df6a2c736cdb6540048))

## [6.0.1](https://github.com/cmdaltctr/omms/compare/v6.0.0...v6.0.1) (2026-11-11)


### Bug Fixes

* keep failed OpenCode units retryable when a profile row exists ([cc4db3c](https://github.com/cmdaltctr/omms/commit/cc4db3cb2c4f58d39a49b449e102fd89300c1e41))
* keep failed OpenCode units retryable when a profile row exists ([e572765](https://github.com/cmdaltctr/omms/commit/e572765d7c0626a9b2a925bcee0fa69723d6ce91))

## [6.0.0](https://github.com/cmdaltctr/omms/compare/v5.10.1...v6.0.0) (2026-11-11)


### ⚠ BREAKING CHANGES

* OpenCode V1 can no longer load OMMS. The package has no ./server export and no @opencode-ai/plugin or @opencode-ai/sdk dependency. The settings chatMessage.maxMemories, chatMessage.maxAgeDays and chatMessage.injectOn are removed; old config files keep loading and the keys are ignored. The Memory limits card shows five rows.

### Features

* support OpenCode V2 only ([ca2a8ce](https://github.com/cmdaltctr/omms/commit/ca2a8ced648cd4a555cdb71261a72e086185b4e7))

## [5.10.1](https://github.com/cmdaltctr/omms/compare/v5.10.0...v5.10.1) (2026-11-11)


### Bug Fixes

* make the memorisation tests pass on Windows ([e98a74e](https://github.com/cmdaltctr/omms/commit/e98a74e3aba7951187fbafc6a06cae430b6ca057))
* make the memorisation tests pass on Windows ([92a93e8](https://github.com/cmdaltctr/omms/commit/92a93e8ea35e9349ecc262623869a59c8739410c))

## [5.10.0](https://github.com/cmdaltctr/omms/compare/v5.9.1...v5.10.0) (2026-11-10)


### Features

* add memorisations, short saved snapshots with ms- IDs ([7dd3563](https://github.com/cmdaltctr/omms/commit/7dd3563973f67ce588f2a41c8578050b90b848e5))
* add memorisations, short saved snapshots with ms- IDs ([24ed99a](https://github.com/cmdaltctr/omms/commit/24ed99a3c507bf7564d25a5acef2dbd674e8333c))


### Bug Fixes

* search recall with the user's words, not the skill text ([91f861f](https://github.com/cmdaltctr/omms/commit/91f861ffdb0ef36e0c3b85b6423acbcb32c62da5))
* use a new temp file name for each lock replace retry ([17d83f6](https://github.com/cmdaltctr/omms/commit/17d83f6ac99c6a4aac10579e3983517e8ca6215f))


### Documentation

* propose add-memorisation OpenSpec change ([c5867df](https://github.com/cmdaltctr/omms/commit/c5867df21b2f9be4115bd7bf92cfbfb99e74ffed))

## [5.9.1](https://github.com/cmdaltctr/omms/compare/v5.9.0...v5.9.1) (2026-11-08)


### Bug Fixes

* address review on the web handover and content cards ([0cbb146](https://github.com/cmdaltctr/omms/commit/0cbb146c5d92bd32377c5b86261fc962e3275f17))
* give content cards one inner card, put Chat after Spaces, and fix icon and chip colours ([0a25c0c](https://github.com/cmdaltctr/omms/commit/0a25c0c9ea935bd559461fee3e6a8c2c7ff74203))
* keep the web app port served during a handover and update a stale global install ([64313db](https://github.com/cmdaltctr/omms/commit/64313dbb6fa70a98c41be8749aadb145e2f0ea48))
* keep the web app port served during a handover, update a stale global install, and tidy content cards ([38d638c](https://github.com/cmdaltctr/omms/commit/38d638c0ebc15ee3bd3ae5cc8392f11a010720fd))

## [5.9.0](https://github.com/cmdaltctr/omms/compare/v5.8.0...v5.9.0) (2026-11-08)


### Features

* web app self-update and compact settings widths ([75ff932](https://github.com/cmdaltctr/omms/commit/75ff932ef4f4dcc645c8c5b8cd2c2db086c62b36))
* web app self-update and compact settings widths ([5a78e60](https://github.com/cmdaltctr/omms/commit/5a78e608e65e0898e00746a650d2d9c26c5edc28))


### Bug Fixes

* address review on web auto-update ([e1d7de5](https://github.com/cmdaltctr/omms/commit/e1d7de53024117345b04ff751cd9f516b9847819))

## [5.8.0](https://github.com/cmdaltctr/omms/compare/v5.7.0...v5.8.0) (2026-11-08)


### Features

* Pi and OpenCode install OMMS updates in the background ([4750543](https://github.com/cmdaltctr/omms/commit/4750543bd0d6eb6602d12ef44b28f7a97ce6a804))


### Bug Fixes

* address second review round on host self-update ([a2dae42](https://github.com/cmdaltctr/omms/commit/a2dae42f78318c7cae64ff498420e79bcaad5730))

## [5.7.0](https://github.com/cmdaltctr/omms/compare/v5.6.1...v5.7.0) (2026-11-08)


### Features

* give new memory spaces random folder ids ([e307367](https://github.com/cmdaltctr/omms/commit/e3073678920334780b21739591fed6dbb805502b))
* give new memory spaces random folder ids ([22b65f3](https://github.com/cmdaltctr/omms/commit/22b65f3bedfe9df0e2aa837889a4a60fc6103a96))
* label space folders and open them from the web card ([d8ccf3c](https://github.com/cmdaltctr/omms/commit/d8ccf3ce1d62e7cc95a1677c3492fa2d6786284a))
* name spaces by display name in text output ([e12c256](https://github.com/cmdaltctr/omms/commit/e12c256d4a9148acc9054fadcea4e38b30aaa06b))

## [5.6.1](https://github.com/cmdaltctr/omms/compare/v5.6.0...v5.6.1) (2026-11-07)


### Bug Fixes

* release the 5.6.0 changes that failed the release smoke ([a1e2826](https://github.com/cmdaltctr/omms/commit/a1e2826060d4eca1bd3cdfe793cc9b7056ee3460))
* release the 5.6.0 changes that failed the release smoke ([cf660e0](https://github.com/cmdaltctr/omms/commit/cf660e0cb907044817e5af4ecc22bc09b670aff9))

## [5.6.0](https://github.com/cmdaltctr/omms/compare/v5.5.0...v5.6.0) (2026-11-07)


### Features

* add a space-bound store, registry links and linked search ([bfe7645](https://github.com/cmdaltctr/omms/commit/bfe76453d61f8de1f1c514eee09fcf8c4aa824c7))
* add space transfer, export, import and their surfaces ([6afb961](https://github.com/cmdaltctr/omms/commit/6afb961f9bf94a37f59d06d6ba53dcbb91bc9312))
* let the Default memory space be renamed in the web app ([01c85be](https://github.com/cmdaltctr/omms/commit/01c85be10c5f12f9ce1c3959197d8c2b9013f920))
* let the Default memory space be renamed in the web app ([72a3237](https://github.com/cmdaltctr/omms/commit/72a32379acd6e966cca5637fbe9786ff08b8d497))
* memory space transfer, export and import ([98cbef4](https://github.com/cmdaltctr/omms/commit/98cbef40c12df9b45b56e8f2b1240965b20763c7))


### Bug Fixes

* close cached read stores before the shared-home cleanup on Windows ([89dc6ab](https://github.com/cmdaltctr/omms/commit/89dc6ab2a30e244c1884f3d350b2258b2e57b66e))

## [5.5.0](https://github.com/cmdaltctr/omms/compare/v5.4.1...v5.5.0) (2026-11-06)


### Features

* add memory spaces ([eac29d8](https://github.com/cmdaltctr/omms/commit/eac29d86fe9ffc15de938a8fbeedfb900215d1ce))
* add memory spaces ([ccbc9e2](https://github.com/cmdaltctr/omms/commit/ccbc9e2c2021e135d06c02c284a8300b5195a5d8))


### Documentation

* **pi:** explain recall row position and the inline entry option ([50c99b6](https://github.com/cmdaltctr/omms/commit/50c99b61defc68ca5941d783c06a351ba0fda007))
* **pi:** explain recall row position and the inline entry option ([0224549](https://github.com/cmdaltctr/omms/commit/022454996dc1490fbac3d194a70c22a3fbb7046b))

## [5.4.1](https://github.com/cmdaltctr/omms/compare/v5.4.0...v5.4.1) (2026-11-03)


### Bug Fixes

* **web:** address review on the memory injection copy ([d439885](https://github.com/cmdaltctr/omms/commit/d439885eb2620739b38aa28a0a2e2c0f4baa8029))
* **web:** say when memory injection runs and what each switch adds ([f7ff08f](https://github.com/cmdaltctr/omms/commit/f7ff08f1cc3a10d23169b4aa0cdbac1367488541))
* **web:** say when memory injection runs and what each switch adds ([e276929](https://github.com/cmdaltctr/omms/commit/e2769296a7c2cc81036ea0f259284d687e65ab32))

## [5.4.0](https://github.com/cmdaltctr/omms/compare/v5.3.1...v5.4.0) (2026-11-03)


### Features

* align memory injection across OpenCode V2, Pi and Claude Code ([a5a5e10](https://github.com/cmdaltctr/omms/commit/a5a5e10044dc85038b5a6027a9a5a5356f137e5c))
* **chat:** need no key for a model server on this machine ([8507c58](https://github.com/cmdaltctr/omms/commit/8507c58ed327b310ac4bb29b2642e821f5928e5e))
* **claude-code:** add opening context, subagent memory and visibleRecall ([143c9d4](https://github.com/cmdaltctr/omms/commit/143c9d4388082b97d20f17afd07c4411dcff8202))
* **core:** add the opening context and subagent memory settings ([8fbce2e](https://github.com/cmdaltctr/omms/commit/8fbce2e7db8cb359d2b58dc205f21331f6f8c552))
* **opencode:** add opening context, resume restore and the subagent gate to V2 ([a7e2c6e](https://github.com/cmdaltctr/omms/commit/a7e2c6ee16a9851bf70873c9e414c1fd3773df58))
* **pi:** add opening context and restore after compaction and resume ([cf609a5](https://github.com/cmdaltctr/omms/commit/cf609a55db88aa22b9ddd9872f4b4d052b6f5497))
* **web:** add the Memory injection section to the Memory page ([4b73ee7](https://github.com/cmdaltctr/omms/commit/4b73ee70e0ddafef8b2a12424cce8b5be2dd5460))


### Bug Fixes

* close seven review findings in the host parity work ([72f844d](https://github.com/cmdaltctr/omms/commit/72f844d2b891c3e805dfc252a9a9e29f369dda68))
* **web:** show a thin, soft outline while typing in a text field ([3c1a271](https://github.com/cmdaltctr/omms/commit/3c1a271fa39bc73c9f1dc231f842eaac7e3a1874))


### Documentation

* document memory injection, host differences and ADR-040; archive add-pi-visible-recall ([f599c37](https://github.com/cmdaltctr/omms/commit/f599c37e73e8a34aa7e24441fb74f39753b428e6))
* **openspec:** move the Memory injection section to the Memory page ([87c5b74](https://github.com/cmdaltctr/omms/commit/87c5b74b8f411a7c57146ecf544397f96680eaa7))
* **openspec:** propose align-recall-host-parity ([d85f0c6](https://github.com/cmdaltctr/omms/commit/d85f0c653ebc24259acd25fe24b003e54a58a83c))
* record the Pi live check in TDR-062 and tick tasks 5.1 and 5.2 ([f1a4c84](https://github.com/cmdaltctr/omms/commit/f1a4c848cc1ed6b9ba4422b74aebfc64c8b00614))
* say chat can use a self-hosted OpenAI-compatible server ([86a9e12](https://github.com/cmdaltctr/omms/commit/86a9e12073af89177325eddc1b62b604266ad9e2))

## [5.3.1](https://github.com/cmdaltctr/omms/compare/v5.3.0...v5.3.1) (2026-11-03)


### Bug Fixes

* **opencode:** keep /omms-recall registered while the TUI runs ([d20c536](https://github.com/cmdaltctr/omms/commit/d20c5362f42fe216f0853e6fd7888fd8748e7b00))
* **opencode:** keep /omms-recall registered while the TUI runs ([fe5e098](https://github.com/cmdaltctr/omms/commit/fe5e0987a079b5b681adf9fac82e4c3b2e5dbf12))


### Documentation

* add ADR-039 and TDR-061 for the OpenCode recall rows ([bd04dca](https://github.com/cmdaltctr/omms/commit/bd04dca43b01aa843ee0deb0b4ac087e80eaed4b))

## [5.3.0](https://github.com/cmdaltctr/omms/compare/v5.2.0...v5.3.0) (2026-11-03)


### Features

* **core:** add recall summary builder and visibleRecall setting ([0a257ee](https://github.com/cmdaltctr/omms/commit/0a257ee55731821305e1ea9dd9883be192b4cfbb))
* **opencode:** show recalls as fold rows in the terminal TUI ([1541654](https://github.com/cmdaltctr/omms/commit/1541654848ec85534f60e4a417e3d09a87207faa))
* **opencode:** show recalls as fold rows in the terminal TUI ([0ddefe8](https://github.com/cmdaltctr/omms/commit/0ddefe871127db81fad446ce71b86cdfec22019d))


### Bug Fixes

* address review findings on the recall rows ([1ad4153](https://github.com/cmdaltctr/omms/commit/1ad415304bd84baf2d1d0212c592a0b394c058d7))
* harden the recall row parser, title and row keys ([af7a638](https://github.com/cmdaltctr/omms/commit/af7a638df3f92e7ce31dfea01510c524cb0864d5))
* **opencode:** silence host-fetch warning for the in-process V2 client ([6aadea8](https://github.com/cmdaltctr/omms/commit/6aadea823e991db4a82d5e7122e3c46ea161d737))
* **web:** give the takeover health check 8s and log the failure reason ([dc8239e](https://github.com/cmdaltctr/omms/commit/dc8239e15c6e01d02a36fb68422674c2fdeaab5e))


### Documentation

* document OpenCode recall rows and record the TUI spike ([87b490c](https://github.com/cmdaltctr/omms/commit/87b490c1d205a865605b0910c0663f2ca2858c4c))
* record the Pi exception to the host parity rule ([1c63e9b](https://github.com/cmdaltctr/omms/commit/1c63e9bc43bbeeffe937a9aff0e6cdf290dede1c))

## [5.2.0](https://github.com/cmdaltctr/omms/compare/v5.1.0...v5.2.0) (2026-11-01)


### Features

* page failure groups and add floating contents to the long web pages ([8181c0d](https://github.com/cmdaltctr/omms/commit/8181c0d3198fa6f6cc6e7b897eae2545c7f4b594))
* page failure groups and add floating contents to the long web pages ([1f986d9](https://github.com/cmdaltctr/omms/commit/1f986d9f55c7f2eb8699302c535898ef7d172913))


### Bug Fixes

* address review findings on the floating contents ([ddf6550](https://github.com/cmdaltctr/omms/commit/ddf6550674cf7a127b57f39ce97cbb58fbde8326))
* rewrite the start lock temp file when its rename reports ENOENT ([edbc5f6](https://github.com/cmdaltctr/omms/commit/edbc5f6a0d5892baae88ef34e8e93db686653a74))

## [5.1.0](https://github.com/cmdaltctr/omms/compare/v5.0.0...v5.1.0) (2026-11-01)


### Features

* add failed tool call details and failure explanation routes ([57d1fa0](https://github.com/cmdaltctr/omms/commit/57d1fa0146d956f75948a810eb8d24998cec2fc4))
* failed tool call details and Explain failures on the Skills page ([9656264](https://github.com/cmdaltctr/omms/commit/96562648cf9e9275de5e625687d5da5e89a9fda4))
* show failed tool calls and explain failures on the Skills page ([1f47ca0](https://github.com/cmdaltctr/omms/commit/1f47ca01bc4e506d813e9eb87e4ab41d759d8211))


### Bug Fixes

* address review findings on failed tool call details ([470af2d](https://github.com/cmdaltctr/omms/commit/470af2dfac73fe6928b45bb58281bb9fa44a8424))


### Documentation

* describe failed tool call details and Explain failures ([e7155e5](https://github.com/cmdaltctr/omms/commit/e7155e5abcbdf28036c97437e965b0fa78f7966c))

## [5.0.0](https://github.com/cmdaltctr/omms/compare/v4.34.1...v5.0.0) (2026-11-01)


### ⚠ BREAKING CHANGES

* GET /api/skills/proposals, the proposals in GET /api/skills/skill, the skills tool "proposals" mode and `om-memory-system skills proposals --json` no longer hold content or diff. Use GET /api/skills/proposals/:id or the "show" mode for them.

### Performance

* list skill proposals as summaries, not full text ([004be7d](https://github.com/cmdaltctr/omms/commit/004be7dbaa01bc119d70c57b8ec7db12e8c634e0))


### Documentation

* correct the archived design on listProposals ([a18eb18](https://github.com/cmdaltctr/omms/commit/a18eb18c550f1e517d42670ee16c130c4dcaece5))

## [4.34.1](https://github.com/cmdaltctr/omms/compare/v4.34.0...v4.34.1) (2026-11-01)


### Bug Fixes

* wrap long lines in the skill proposal diff ([846959c](https://github.com/cmdaltctr/omms/commit/846959ca4bb4c5f239c9c210d835d0e2af520df2))
* wrap long lines in the skill proposal diff ([3bef893](https://github.com/cmdaltctr/omms/commit/3bef89394fe8dd8f26a0921197de732ddf44b7d7))

## [4.34.0](https://github.com/cmdaltctr/omms/compare/v4.33.1...v4.34.0) (2026-10-31)


### Features

* let the memory chat answer from skill facts ([05fc987](https://github.com/cmdaltctr/omms/commit/05fc98714b7fd1c072ef1b51a07e8a6588b36967))
* let the memory chat answer from skill facts ([ea969e2](https://github.com/cmdaltctr/omms/commit/ea969e2b9e99eaa6d27ec00d053e445c4ae5ffcf))

## [4.33.1](https://github.com/cmdaltctr/omms/compare/v4.33.0...v4.33.1) (2026-10-31)


### Bug Fixes

* skills test builds its file paths so Windows can read them ([1c6c5a8](https://github.com/cmdaltctr/omms/commit/1c6c5a866f646f96d1c1b63586dde7726cae6fed))
* skills test builds its file paths so Windows can read them ([61433ee](https://github.com/cmdaltctr/omms/commit/61433ee2370aa80ad1dcc0044718c6bf418d6740))

## [4.33.0](https://github.com/cmdaltctr/omms/compare/v4.32.0...v4.33.0) (2026-10-31)


### Features

* mark modified skills in the skills API ([ff5791a](https://github.com/cmdaltctr/omms/commit/ff5791a0d5ec8c85e31f7f80562b1a21daa91a4b))
* show modified skills, filters and compact proposal cards ([1a425ee](https://github.com/cmdaltctr/omms/commit/1a425eea5647f75cf02201956c518f25902a6168))
* show modified skills, filters and compact proposal cards ([5a19b84](https://github.com/cmdaltctr/omms/commit/5a19b84b95cacacc20661434041f73a513238fd1))


### Bug Fixes

* address review on the modified skills change ([f57b6c3](https://github.com/cmdaltctr/omms/commit/f57b6c30ce181119a3deebab55b7afd3119b99f8))

## [4.32.0](https://github.com/cmdaltctr/omms/compare/v4.31.2...v4.32.0) (2026-10-31)


### Features

* add paging, history and activity routes to the skills API ([877b14c](https://github.com/cmdaltctr/omms/commit/877b14ccbe2d37f66e9fd3bcda73564c85cd5325))
* page, sort and chart the Skills page ([871cd47](https://github.com/cmdaltctr/omms/commit/871cd479328b27696c71354adec5d37f556b22c5))
* page, sort and chart the Skills page ([10a0354](https://github.com/cmdaltctr/omms/commit/10a0354abad27558f671b01b67ab52647a55c06e))


### Bug Fixes

* address review on the Skills page ([df815b2](https://github.com/cmdaltctr/omms/commit/df815b2fcb6ff0481b4cdeac6937f6e673d955dd))

## [4.31.2](https://github.com/cmdaltctr/omms/compare/v4.31.1...v4.31.2) (2026-10-31)


### Bug Fixes

* give skill learning actions visible feedback ([e765ab8](https://github.com/cmdaltctr/omms/commit/e765ab82c84f19cb352eafe9fa3254eb989aabcb))
* give skill learning actions visible feedback ([44bfca0](https://github.com/cmdaltctr/omms/commit/44bfca06d6daf93d5d0f767bcfe6b79e79c37ce0))
* keep the OpenAI provider under its size ceiling ([7c8de69](https://github.com/cmdaltctr/omms/commit/7c8de693ff1099d72397d1b0c4d6e3806213e0e9))

## [4.31.1](https://github.com/cmdaltctr/omms/compare/v4.31.0...v4.31.1) (2026-10-31)


### Bug Fixes

* make skill learning tests pass on Windows ([f4bd12c](https://github.com/cmdaltctr/omms/commit/f4bd12cfc3bd8d4a901d5bdad360842863dd5de5))
* make skill learning tests pass on Windows ([833c089](https://github.com/cmdaltctr/omms/commit/833c0898494cc542ca2110ccae3576bc9c5c91b0))

## [4.31.0](https://github.com/cmdaltctr/omms/compare/v4.30.1...v4.31.0) (2026-10-31)


### Features

* skill learning — record agent turns, rank skills and draft improvements ([81531ca](https://github.com/cmdaltctr/omms/commit/81531ca27140b2e169849e3d08864fb72da23c72))
* skill learning — record agent turns, rank skills and draft improvements ([f801fdd](https://github.com/cmdaltctr/omms/commit/f801fddae5abe9c3c2c6e9b660b3e92a102efbc2))


### Bug Fixes

* address code review on skill learning ([f99e004](https://github.com/cmdaltctr/omms/commit/f99e00426a55c6398540483b153c65454e2492e6))

## [4.30.1](https://github.com/cmdaltctr/omms/compare/v4.30.0...v4.30.1) (2026-10-30)


### Bug Fixes

* stop a macOS runner shortage from blocking npm releases ([5b86295](https://github.com/cmdaltctr/omms/commit/5b862954c2f0ca890037069041d55b3e6141318b))
* stop a macOS runner shortage from blocking npm releases ([c0eefb3](https://github.com/cmdaltctr/omms/commit/c0eefb3e43ddc6fa471a3f4a0c4c007b74ce4c69))

## [4.30.0](https://github.com/cmdaltctr/omms/compare/v4.29.1...v4.30.0) (2026-10-30)


### Features

* show the last live save on host cards and add an Appearance section ([8d3ee5d](https://github.com/cmdaltctr/omms/commit/8d3ee5d1e614354d4d6094372eb7b7e33923da63))
* show the last live save on host cards and add an Appearance section ([19a4f7e](https://github.com/cmdaltctr/omms/commit/19a4f7e7409406c7869f5d2c554bb98a8ed3d45b))


### Bug Fixes

* let System theme win over a theme saved under the old opencode-mem key ([a23530f](https://github.com/cmdaltctr/omms/commit/a23530f0897b95879d240ce4d5d358f28696dd93))

## [4.29.1](https://github.com/cmdaltctr/omms/compare/v4.29.0...v4.29.1) (2026-10-30)


### Documentation

* explain a release smoke cancelled for lack of a macOS runner ([b3395c5](https://github.com/cmdaltctr/omms/commit/b3395c5aae04f374c8bde539768326957035650e))
* explain a release smoke cancelled for lack of a macOS runner ([f74db81](https://github.com/cmdaltctr/omms/commit/f74db81d96ea2133cc4ac19f84678bf0c626b442))

## [4.29.0](https://github.com/cmdaltctr/omms/compare/v4.28.3...v4.29.0) (2026-10-30)


### Features

* minimise a running AI Cleanup to a status pill ([8e03236](https://github.com/cmdaltctr/omms/commit/8e032366d0c189d69aef7bf2a2a4ea61c9284d69))
* minimise a running AI Cleanup to a status pill ([f5d7f45](https://github.com/cmdaltctr/omms/commit/f5d7f45bb88406923afaadbe85385fb0bd11ba1e))


### Bug Fixes

* keep the AI Cleanup pill reading the job and wait for a fresh read on reopen ([5802bb2](https://github.com/cmdaltctr/omms/commit/5802bb24b46e398b7adf04efb5fe11a5b41c6704))

## [4.28.3](https://github.com/cmdaltctr/omms/compare/v4.28.2...v4.28.3) (2026-10-28)


### Bug Fixes

* let the update button's npm find node in a login item ([0108c5f](https://github.com/cmdaltctr/omms/commit/0108c5f49e3d3b9a441815576e5c07211139086c))
* let the update button's npm find node in a login item ([1916e10](https://github.com/cmdaltctr/omms/commit/1916e10847eec7979b212e6490652121bcbf83ea))

## [4.28.2](https://github.com/cmdaltctr/omms/compare/v4.28.1...v4.28.2) (2026-10-28)


### Bug Fixes

* expect the capitalised OMMS title in the release smoke test ([8dea68f](https://github.com/cmdaltctr/omms/commit/8dea68fa94542974290e58bb8ce3a777a9d47685))
* follow the system light or dark setting until the user picks a theme ([b24cd6c](https://github.com/cmdaltctr/omms/commit/b24cd6c069c2a24deb90f6139413f6cb3ef5054f))
* keep the theme choice right when browser storage is blocked ([0508e08](https://github.com/cmdaltctr/omms/commit/0508e083d8456c63d58ab8cc8b84baf1e0f80162))
* unblock the release smoke test and follow the system theme ([82e99de](https://github.com/cmdaltctr/omms/commit/82e99de3aad1c255e833f5589851bb14cb48de0d))

## [4.28.1](https://github.com/cmdaltctr/omms/compare/v4.28.0...v4.28.1) (2026-10-28)


### Bug Fixes

* keep html lang and theme-color in step with the UI ([028d49a](https://github.com/cmdaltctr/omms/commit/028d49ab66e4866c95cd4da0b9023d3602db05a0))
* name OMMS in the browser tab and add page metadata ([701137c](https://github.com/cmdaltctr/omms/commit/701137c9c357b05ddeca70b2c0e78800a6f801cc))
* name OMMS in the browser tab and keep page metadata in step ([2edbcc4](https://github.com/cmdaltctr/omms/commit/2edbcc4f680cc64076d85b57579afd0897f7e609))

## [4.28.0](https://github.com/cmdaltctr/omms/compare/v4.27.0...v4.28.0) (2026-10-19)


### Features

* show automatic import as running, and fix Ignore all feedback ([4294c57](https://github.com/cmdaltctr/omms/commit/4294c57d4e7fc0c97517f268a97a12a675d199fc))
* show automatic import as running, and fix Ignore all feedback ([f99bc39](https://github.com/cmdaltctr/omms/commit/f99bc3996ef3377dfad36d936988c039fedf8de1))

## [4.27.0](https://github.com/cmdaltctr/omms/compare/v4.26.2...v4.27.0) (2026-10-19)


### Features

* show import progress and finish feedback, hide handled sessions ([125a482](https://github.com/cmdaltctr/omms/commit/125a482e9b4286be847a4ea5b24902f62d5ab8cf))
* show import progress and finish feedback, hide handled sessions ([f972e17](https://github.com/cmdaltctr/omms/commit/f972e1781d9a79670e6974dbd806e4b9d1a91dac))


### Bug Fixes

* show an error when the settings reload after an import fails ([a91cba0](https://github.com/cmdaltctr/omms/commit/a91cba048d3d2d140047aa088eb7158dee803c24))

## [4.26.2](https://github.com/cmdaltctr/omms/compare/v4.26.1...v4.26.2) (2026-10-19)


### Bug Fixes

* keep host status separate from the group status in import results ([18fad33](https://github.com/cmdaltctr/omms/commit/18fad331fe6e98da59e48c2cfecbc245b55c8d67))
* show only a host's own import results and clear session lists on scope change ([725295a](https://github.com/cmdaltctr/omms/commit/725295a7c18b49f067e3d548ba82d06af5c9c49c))
* show only a host's own import results and clear session lists on scope change ([a3bd5af](https://github.com/cmdaltctr/omms/commit/a3bd5afadf6660cc4c1cfc091bf11afbbfe745f7))

## [4.26.1](https://github.com/cmdaltctr/omms/compare/v4.26.0...v4.26.1) (2026-10-18)


### Bug Fixes

* build the 20 MB avatar test file without a huge array spread ([3b17b16](https://github.com/cmdaltctr/omms/commit/3b17b1671d81be011743a0abd934fac0b1219f37))
* build the 20 MB avatar test file without a huge array spread ([ff7e59a](https://github.com/cmdaltctr/omms/commit/ff7e59aa04ce85be81f4986dafb52e6f77f6ad9b))

## [4.26.0](https://github.com/cmdaltctr/omms/compare/v4.25.1...v4.26.0) (2026-10-18)


### Features

* add log levels and a live Settings log ([d61641c](https://github.com/cmdaltctr/omms/commit/d61641c9d9dfffe5f230d1b918c28976e22179ec))
* organise the Memory page by host and add log levels ([a3b23b5](https://github.com/cmdaltctr/omms/commit/a3b23b5cdd998b085d9a28a42a3a1f50c93537a0))
* **web:** organise the Memory page by host ([ec06f72](https://github.com/cmdaltctr/omms/commit/ec06f723e21530e2e9073fc711a4e702a5208375))


### Bug Fixes

* **importer:** keep unresolved folders after a backfill and answer Run now ([36fd8b5](https://github.com/cmdaltctr/omms/commit/36fd8b51f8f6fc98f6961254761463b880cb9d32))

## [4.25.1](https://github.com/cmdaltctr/omms/compare/v4.25.0...v4.25.1) (2026-10-18)


### Bug Fixes

* keep citation buttons out of attributes, code and links ([1b3182c](https://github.com/cmdaltctr/omms/commit/1b3182c3bef794bf20e205a241c8cc7b049ae298))
* render markdown in chat answers and keep the chat list in view ([bde3660](https://github.com/cmdaltctr/omms/commit/bde3660da4af384f35663538d4f6f886bb9715e7))
* render markdown in chat answers and keep the chat list in view ([1826f40](https://github.com/cmdaltctr/omms/commit/1826f402d433bb179bc77709f051e93179aa3589))

## [4.25.0](https://github.com/cmdaltctr/omms/compare/v4.24.0...v4.25.0) (2026-10-18)


### Features

* match exact words in memory search and pick profile items by relevance ([f3ce8ad](https://github.com/cmdaltctr/omms/commit/f3ce8ad616c966269f8688b4ed111aded709fb18))
* match exact words in memory search and pick profile items by relevance ([ff3e2ea](https://github.com/cmdaltctr/omms/commit/ff3e2ea3b5babe206edcd8e090ffc6e0381a81a1))


### Bug Fixes

* apply review findings to the keyword search change ([e94f160](https://github.com/cmdaltctr/omms/commit/e94f160eb37cf94dac9b19df4e8a61f0b5790d68))
* keep profile item text out of the profile inject log ([0967d2c](https://github.com/cmdaltctr/omms/commit/0967d2c6fd85e790dbe5fd9e1f391770bbf4320b))

## [4.24.0](https://github.com/cmdaltctr/omms/compare/v4.23.0...v4.24.0) (2026-10-18)


### Features

* chat with memories in the web UI ([e9d6333](https://github.com/cmdaltctr/omms/commit/e9d6333036c4baffb9b11d02ebe71f84c33899e4))
* chat with memories, profile evidence dialog, and search fixes ([bffa623](https://github.com/cmdaltctr/omms/commit/bffa623243e6bf1a63e938ae138307b2511e68d6))
* open profile evidence in a dialog ([465a10c](https://github.com/cmdaltctr/omms/commit/465a10c46da256eeb1f54a0d0c22fc95cc856f16))


### Bug Fixes

* address review findings on chat, tag match and private prompts ([eeb17cf](https://github.com/cmdaltctr/omms/commit/eeb17cf776a024366e2d2ef55657426c732d4f24))
* match memory tags as whole words in search ([8bc85c9](https://github.com/cmdaltctr/omms/commit/8bc85c98f10ebb7e0b35387e464557487814a81c))
* strip private text from OpenCode prompts before saving ([44824b4](https://github.com/cmdaltctr/omms/commit/44824b4139ab5c2b9945e60ad0eabb19c3f1f689))


### Documentation

* keep cited memory text as written in chats.db ([83d6dee](https://github.com/cmdaltctr/omms/commit/83d6deefb2cc1dd8433c7b97cc1f638e2d93be78))
* record the chat, tag-match, private-text and dialog decisions ([046b6da](https://github.com/cmdaltctr/omms/commit/046b6dadd0db26a97c189f68b484220e89c56cf7))
* record the live chat check in the memory-chat tasks ([7b7315c](https://github.com/cmdaltctr/omms/commit/7b7315c21d8358d6efdb544c6db645ff90de4314))

## [4.23.0](https://github.com/cmdaltctr/omms/compare/v4.22.0...v4.23.0) (2026-10-17)


### Features

* add an opt-in memory reranker and a threshold that follows the embedder ([03259c9](https://github.com/cmdaltctr/omms/commit/03259c917dda63cfc77f48844c91cd828300eefe))
* add an opt-in memory reranker and a threshold that follows the embedder ([cd7be76](https://github.com/cmdaltctr/omms/commit/cd7be761be4c46040ecdf8f17a26cf676752488d))


### Bug Fixes

* address CodeRabbit review on the reranker ([84dd923](https://github.com/cmdaltctr/omms/commit/84dd9234e2c79266f9d089432cdaea65a2a36c18))

## [4.22.0](https://github.com/cmdaltctr/omms/compare/v4.21.0...v4.22.0) (2026-10-17)


### Features

* set the memory language from the Settings page ([af78857](https://github.com/cmdaltctr/omms/commit/af78857f203def652da64148ebefbad40a01f305))


### Bug Fixes

* let the Windows package smoke leave a scratch folder that is still open ([5884860](https://github.com/cmdaltctr/omms/commit/588486095af03a49effc40105be31cd2b30ddb5e))
* let the Windows package smoke leave a scratch folder that is still open ([44ec6ca](https://github.com/cmdaltctr/omms/commit/44ec6ca2e8ecb880b52f313c4cb73dbbd45e2f2f))
* write memories in English when the prompt is too short to detect a language ([f07cbe1](https://github.com/cmdaltctr/omms/commit/f07cbe10532b5c494f3157761604e9b141641eb9))
* write memories in English when the prompt is too short to detect a language ([79fb282](https://github.com/cmdaltctr/omms/commit/79fb28212b29b06e47ddb50077318a1fb230a25f))

## [4.21.0](https://github.com/cmdaltctr/omms/compare/v4.20.1...v4.21.0) (2026-10-17)


### Features

* clean up the profile by itself on every host, with undo ([da6ca1d](https://github.com/cmdaltctr/omms/commit/da6ca1d2edf995f97045af4dc7a2fdee7c25edd2))
* clean up the profile by itself on every host, with undo ([2b34e23](https://github.com/cmdaltctr/omms/commit/2b34e230d7fe9b7c37f20d953e204b24ea8c87d1))


### Bug Fixes

* take the restore record id from the insert and expire old records on their own ([94bc36d](https://github.com/cmdaltctr/omms/commit/94bc36d4726ce6c3f7a90c9e41c93f1d93617a20))


### Documentation

* say that Undo loses a later update to a merged item ([5500e88](https://github.com/cmdaltctr/omms/commit/5500e8898e69aa285d9a7fa65b2e64f0ac88b7dc))

## [4.20.1](https://github.com/cmdaltctr/omms/compare/v4.20.0...v4.20.1) (2026-10-17)


### Bug Fixes

* give the compaction agent test a 30-second limit ([8e5237f](https://github.com/cmdaltctr/omms/commit/8e5237f1cd8156597ad2f7d34746b322bd211fc5))
* give the compaction agent test a 30-second limit ([e634116](https://github.com/cmdaltctr/omms/commit/e634116a2bdc74cce5a0e6976b7c8f7a41c3a862))

## [4.20.0](https://github.com/cmdaltctr/omms/compare/v4.19.1...v4.20.0) (2026-10-17)


### Features

* run AI Cleanup in batches as a background job ([9d890dc](https://github.com/cmdaltctr/omms/commit/9d890dce9e38936fe96eac82d6f5ba4ccea695c4))
* run AI Cleanup in batches as a background job ([994f7f8](https://github.com/cmdaltctr/omms/commit/994f7f8356d561932cbeaaee9c81dc7761b92cc6))


### Bug Fixes

* keep AI Cleanup inside its batch and through a failed poll ([25f8416](https://github.com/cmdaltctr/omms/commit/25f84166784ec4e435bae29759e08fcc7f241f5f))

## [4.19.1](https://github.com/cmdaltctr/omms/compare/v4.19.0...v4.19.1) (2026-10-16)


### Bug Fixes

* stop stale profile saves from overwriting newer versions ([b7f3012](https://github.com/cmdaltctr/omms/commit/b7f301263eceeb4ed573dcdc61172d52f4403cee))
* stop stale profile saves from overwriting newer versions ([2d3b57f](https://github.com/cmdaltctr/omms/commit/2d3b57ff467ae167da68ca19bfab9e4b3ef4f13d))


### Documentation

* point ADR-028 and TDR-050 at the archived change folder ([1ddbf5b](https://github.com/cmdaltctr/omms/commit/1ddbf5bcbecda1063cee41bc193b4c670b35f9ed))

## [4.19.0](https://github.com/cmdaltctr/omms/compare/v4.18.0...v4.19.0) (2026-10-16)


### Features

* explain the profile cleanup buttons and selection shortcuts ([c56e2f8](https://github.com/cmdaltctr/omms/commit/c56e2f83f473756056ac5b4e0240e3808057d468))
* explain the profile cleanup buttons and show the cleanup preview state ([abdd516](https://github.com/cmdaltctr/omms/commit/abdd5164a7babe4cad6c99357e704d7ead9e42dc))
* show the cleanup preview state on the Profile page ([a208606](https://github.com/cmdaltctr/omms/commit/a208606fe39514c0a54a9ea919ba996f15e30b3b))


### Documentation

* **openspec:** propose profile cleanup progress banner ([57009a2](https://github.com/cmdaltctr/omms/commit/57009a22b0bd84a21896c17000885271386aa1cb))

## [4.18.0](https://github.com/cmdaltctr/omms/compare/v4.17.1...v4.18.0) (2026-10-15)


### Features

* show a status glyph in the Pi, OpenCode and Claude Code footers ([f6b72d0](https://github.com/cmdaltctr/omms/commit/f6b72d0e5a8b9341e84eae2b6056d0b932f75530))
* show a status glyph in the Pi, OpenCode and Claude Code footers ([670d75e](https://github.com/cmdaltctr/omms/commit/670d75e39509a8cd98f75bdb8973d8c6c69242b3))

## [4.17.1](https://github.com/cmdaltctr/omms/compare/v4.17.0...v4.17.1) (2026-10-15)


### Bug Fixes

* clean up category cleanup test folders with the shared Windows helper ([341e8c4](https://github.com/cmdaltctr/omms/commit/341e8c450025fe2fd38a51c7b865d2c868fbac86))
* clean up category cleanup test folders with the shared Windows helper ([da9c90a](https://github.com/cmdaltctr/omms/commit/da9c90a20fca9775d314915ac33dd134eea89246))
* make two tests pass on slow Windows and busy Ubuntu runners ([f171c2c](https://github.com/cmdaltctr/omms/commit/f171c2ca726973f938bb8ca4a5adce6ca2222bc5))

## [4.17.0](https://github.com/cmdaltctr/omms/compare/v4.16.1...v4.17.0) (2026-10-15)


### Features

* reuse the profile model's answers between category cleanup previews ([092420f](https://github.com/cmdaltctr/omms/commit/092420f62bd706341fec56c97da43fb81ad5bf18))


### Bug Fixes

* apply category cleanup after profile learning saved a newer version ([e8b9b8c](https://github.com/cmdaltctr/omms/commit/e8b9b8c227bc92889d267bca9ed71a6fbafba494))
* category cleanup applies after learning; feat: reuse model answers between previews ([faad018](https://github.com/cmdaltctr/omms/commit/faad0180bfe053bd979a4f0bd4cc9f8d69a1c415))
* skip corrupt saved model answers when loading the cleanup cache ([ef3911b](https://github.com/cmdaltctr/omms/commit/ef3911bf04871e3b858154c0a2078ba1c180040b))

## [4.16.1](https://github.com/cmdaltctr/omms/compare/v4.16.0...v4.16.1) (2026-10-14)


### Documentation

* **skills:** record the web UI stack in the omms-design skill ([96d2340](https://github.com/cmdaltctr/omms/commit/96d2340f1b6e01c362e8f24cc8fc87370560c6bb))
* **skills:** record the web UI stack in the omms-design skill ([9cb3ed7](https://github.com/cmdaltctr/omms/commit/9cb3ed7f5804ddaa04b430d7e2e7b84557d1bfbb))

## [4.16.0](https://github.com/cmdaltctr/omms/compare/v4.15.0...v4.16.0) (2026-10-14)


### Features

* **claude-code:** show OMMS memory use in the chat ([cb0e7be](https://github.com/cmdaltctr/omms/commit/cb0e7bea1df3f19fc28a33f7034d010796d5ff43))
* **claude-code:** show OMMS memory use in the chat ([df5e16f](https://github.com/cmdaltctr/omms/commit/df5e16fdee10b47b036b9702ebc230c79cd1cb2f))


### Bug Fixes

* **claude-code:** stop a prompt with no memories naming a later recall ([c00d4ab](https://github.com/cmdaltctr/omms/commit/c00d4ab880a09fbc08f8daf8936fa9b5cbdc8bc9))

## [4.15.0](https://github.com/cmdaltctr/omms/compare/v4.14.1...v4.15.0) (2026-10-13)


### Features

* add category cleanup dialog to the user profile page ([1f83542](https://github.com/cmdaltctr/omms/commit/1f8354226bd81f87c10a765fd7878920525644b8))
* add category cleanup web API and CLI command ([f00f177](https://github.com/cmdaltctr/omms/commit/f00f177bd816520f3f59dce709d133d8af04bf89))
* add smart category cleanup service ([ea52f5c](https://github.com/cmdaltctr/omms/commit/ea52f5c3e2dfabe29b060d0f9a84ce7f10fcf84c))
* run category cleanup preview as a background job ([f96c131](https://github.com/cmdaltctr/omms/commit/f96c131f427314420821c90d2c517ff3c18012df))
* smart profile category cleanup, workflow fix and category spelling repair ([53fa648](https://github.com/cmdaltctr/omms/commit/53fa648cc3755264d7aace6595084a5359596066))


### Bug Fixes

* address review on category cleanup and workflow steps ([3c4ffe7](https://github.com/cmdaltctr/omms/commit/3c4ffe7f09d302e11fd958742ebbeeaad6b0dd2d))
* give the cleanup name field the full row on phones ([2aeef01](https://github.com/cmdaltctr/omms/commit/2aeef01ead4bd43f1f13bb6d78202fcdee5c63b7))
* normalise profile category spellings ([8979736](https://github.com/cmdaltctr/omms/commit/89797366de144e51842b6cc373d1604edc50fff7))
* stop workflows collapsing into one profile entry ([1b0a6a3](https://github.com/cmdaltctr/omms/commit/1b0a6a37a314930d931e6e410ef62ef01f0b25d6))


### Documentation

* **experiments:** add memory decision experiments 01 to 23 and their records ([60b183a](https://github.com/cmdaltctr/omms/commit/60b183abd9a87ec8cf7e535c5a7645579bd9cd3e))
* **experiments:** add memory decision experiments 01 to 23 and their records ([423865c](https://github.com/cmdaltctr/omms/commit/423865c24cdff7541c813523c352f92b272e2dbc))
* **openspec:** archive normalise-profile-categories ([a2f9744](https://github.com/cmdaltctr/omms/commit/a2f9744fdd053db9c5d526ac5e7bd6b665ee11c2))
* **openspec:** archive smart-category-cleanup ([81f17bf](https://github.com/cmdaltctr/omms/commit/81f17bf7e5462ecb05e2e3e8938073e920a140e0))
* **openspec:** plan smart category cleanup ([f55ab9d](https://github.com/cmdaltctr/omms/commit/f55ab9d63519ef7ac12d8c9a1772eea9eb1df6fe))
* **tdr:** record live profile category measurement ([b4121ba](https://github.com/cmdaltctr/omms/commit/b4121ba4f8ee4fe4e1e6cebf1b8713ddc3b42918))
* **tdr:** record the live category cleanup apply ([c34eec7](https://github.com/cmdaltctr/omms/commit/c34eec7478e959f4e3b9ec5969ab206210511121))

## [4.14.1](https://github.com/cmdaltctr/omms/compare/v4.14.0...v4.14.1) (2026-10-08)


### Bug Fixes

* escape JSON paths in unresolved preview test ([edf47cd](https://github.com/cmdaltctr/omms/commit/edf47cd9042ddcb170b67b39984c259fd9eb8a98))
* escape JSON paths in unresolved preview test ([46d7cbd](https://github.com/cmdaltctr/omms/commit/46d7cbdeb51c12784f1c46cb622d4648d7b2e3f7))

## [4.14.0](https://github.com/cmdaltctr/omms/compare/v4.13.3...v4.14.0) (2026-10-08)


### Features

* **web:** add memory workspace and sequential history imports ([96c1e94](https://github.com/cmdaltctr/omms/commit/96c1e9483da0b007b39ba839a873079baf18cf9d))
* **web:** add memory workspace and sequential history imports ([25e3c29](https://github.com/cmdaltctr/omms/commit/25e3c29635c21f7e580158d1dc05e92462b9c4f8))

## [4.13.3](https://github.com/cmdaltctr/omms/compare/v4.13.2...v4.13.3) (2026-10-07)


### Bug Fixes

* publish complete cross-process write locks ([beae596](https://github.com/cmdaltctr/omms/commit/beae59683ccedcb11d3edfda61114374168f1498))
* publish complete cross-process write locks ([7892a55](https://github.com/cmdaltctr/omms/commit/7892a554078a312a19af51ff4eef50940c4c9f70))

## [4.13.2](https://github.com/cmdaltctr/omms/compare/v4.13.1...v4.13.2) (2026-10-07)


### Bug Fixes

* finish releases, update every host soon after approval, test Windows before release ([896a2ea](https://github.com/cmdaltctr/omms/commit/896a2eab80ac4a07604172e5d7a92e2ba7719739))
* resume the release approval after npm shows the version ([c196c78](https://github.com/cmdaltctr/omms/commit/c196c78f779f2864eea5bcb0512ed9d9b3fa864c))
* update the Claude plugin and the web app notice soon after a release ([661afd1](https://github.com/cmdaltctr/omms/commit/661afd11dd4033c8d530b5c8f386bea7be6fde9b))

## [4.13.1](https://github.com/cmdaltctr/omms/compare/v4.13.0...v4.13.1) (2026-10-07)


### Bug Fixes

* skip four slow tests on Windows ([b7e2e2d](https://github.com/cmdaltctr/omms/commit/b7e2e2d5a6340d63888b86fb79b6f46df0c45827))
* skip four slow tests on Windows ([72f702f](https://github.com/cmdaltctr/omms/commit/72f702f5e5430cf3d44bb52c97b14c96f6ddf904))

## [4.13.0](https://github.com/cmdaltctr/omms/compare/v4.12.0...v4.13.0) (2026-10-07)


### Features

* keep profile workflows longer and rebuild the profile from history ([46c69d6](https://github.com/cmdaltctr/omms/commit/46c69d613b93b9416c0c18b2b505af0ac5eb4b6a))
* keep profile workflows longer and rebuild the profile from history ([122a8df](https://github.com/cmdaltctr/omms/commit/122a8df967843b22d0258e02dd99a355b6c0baa1))


### Bug Fixes

* address review findings on workflow retention and test isolation ([56adbfd](https://github.com/cmdaltctr/omms/commit/56adbfdd2352bb1dc6f5eae1d6185a9165ae5f1c))
* re-analyse each history prompt once and block unisolated test runs ([6c05ecd](https://github.com/cmdaltctr/omms/commit/6c05ecd77d456684023dc1adb15ccb912374f961))
* run tests in an empty home folder ([d0109dc](https://github.com/cmdaltctr/omms/commit/d0109dcd31a8733e8130a2e8f538f0823710783e))

## [4.12.0](https://github.com/cmdaltctr/omms/compare/v4.11.1...v4.12.0) (2026-10-07)


### Features

* **web:** label filter, project rename, prompt and memory mini cards with See more ([02273b6](https://github.com/cmdaltctr/omms/commit/02273b60c6cb39a3b89d59875d12afec4382f3cf))
* **web:** label filter, project rename, prompt and memory mini cards with See more ([f0ffc7b](https://github.com/cmdaltctr/omms/commit/f0ffc7b32092f7b895990873d798daa21a2c1a9f))

## [4.11.1](https://github.com/cmdaltctr/omms/compare/v4.11.0...v4.11.1) (2026-10-07)


### Bug Fixes

* list workflow steps one per row and colour profile category pills ([4c38c38](https://github.com/cmdaltctr/omms/commit/4c38c3826c3b87c5379de197ef2eb149f165cdac))
* list workflow steps one per row and colour profile category pills ([ca66fd9](https://github.com/cmdaltctr/omms/commit/ca66fd9813723da612e79628eccb70b905205960))

## [4.11.0](https://github.com/cmdaltctr/omms/compare/v4.10.0...v4.11.0) (2026-10-07)


### Features

* add web update command ([6234334](https://github.com/cmdaltctr/omms/commit/62343349051ced8090cf8140bee6470937f3699a))
* add web update command ([4b20da0](https://github.com/cmdaltctr/omms/commit/4b20da027b1d28703da6265dbaf72941750a19d4))
* restyle profile workflow cards and memory headings ([f67e888](https://github.com/cmdaltctr/omms/commit/f67e8885d2aa4329fb80d2437206fdee70551ad6))
* restyle profile workflow cards and memory headings ([20efbcf](https://github.com/cmdaltctr/omms/commit/20efbcf2d8d4b6165a2b6065855d8ce1fb9f1947))


### Bug Fixes

* tidy web update docs and start lock handling ([268ece0](https://github.com/cmdaltctr/omms/commit/268ece00c7b9328de9565c5bd5401de5b5015d2c))
* tidy web update docs and start lock handling ([6349e9d](https://github.com/cmdaltctr/omms/commit/6349e9d0eeb8f42ed2c524582cc19354f4988296))

## [4.10.0](https://github.com/cmdaltctr/omms/compare/v4.9.1...v4.10.0) (2026-10-07)


### Features

* show the web app version and add a one-click update ([ab4ba53](https://github.com/cmdaltctr/omms/commit/ab4ba53688cee8622f9bad6306e7d87002264205))


### Bug Fixes

* close PR 104 review findings ([bf39f5c](https://github.com/cmdaltctr/omms/commit/bf39f5c817a7e728fe06ad9a780b89b7b57f42b0))
* close second PR 104 review findings ([b28eb13](https://github.com/cmdaltctr/omms/commit/b28eb13172ebcf1189db19e1094348415279a409))
* match the Windows npm path in the update install test ([e5fafd9](https://github.com/cmdaltctr/omms/commit/e5fafd948e6199f2d525439645ab55783b708928))
* tolerate EBUSY when removing the real-process test home on Windows ([066dbf4](https://github.com/cmdaltctr/omms/commit/066dbf4bd17496c7545058e6bde07975dbf1cbfb))

## [4.9.1](https://github.com/cmdaltctr/omms/compare/v4.9.0...v4.9.1) (2026-10-06)


### Bug Fixes

* close restart handoff review findings ([e888ed7](https://github.com/cmdaltctr/omms/commit/e888ed758059ab9a55ee56d630aca73a7e835c27))
* restart waits for its own web app copy ([eda93de](https://github.com/cmdaltctr/omms/commit/eda93dee21ac881badddcc0b170bacb9d79899d9))
* restart waits for its own web app copy ([afd7b5a](https://github.com/cmdaltctr/omms/commit/afd7b5a55887fc3f6b08857a01c0240a403d917f))

## [4.9.0](https://github.com/cmdaltctr/omms/compare/v4.8.0...v4.9.0) (2026-10-06)


### Features

* **web:** clean up directory maps with smarter suggestions and ignore ([0c25f95](https://github.com/cmdaltctr/omms/commit/0c25f950c7a0a19f529c0f2bc6b114c1c40ddc96))
* **web:** clean up directory maps with smarter suggestions and ignore ([f89a479](https://github.com/cmdaltctr/omms/commit/f89a4790aacf5cd098e0c0f4d702484d49519bc1))


### Bug Fixes

* address CodeRabbit review on directory maps ([ba2b7e2](https://github.com/cmdaltctr/omms/commit/ba2b7e2cc595cef508d5239ef97f1db69560428d))
* apply only the newest backfill run reply ([b6061d4](https://github.com/cmdaltctr/omms/commit/b6061d4d335cb55ff64e35bb4f763405fd7543e9))
* close remaining directory maps review findings ([2c26b40](https://github.com/cmdaltctr/omms/commit/2c26b40f08e4a5470c8c5c0a18e2424d2a31c87e))
* close second directory maps review ([b3a094f](https://github.com/cmdaltctr/omms/commit/b3a094f8bd3aa3ec8c3ee41b65d5d9cdcc1e2d67))
* match directory paths across forms and Windows separators ([6af1b9d](https://github.com/cmdaltctr/omms/commit/6af1b9d1d5b9920d974d39c206f8947840e5c911))
* resolve both sides when matching ignored directories ([d11628d](https://github.com/cmdaltctr/omms/commit/d11628ddf1b526d7ceeb89a69bef24d2dbcafe09))

## [4.8.0](https://github.com/cmdaltctr/omms/compare/v4.7.0...v4.8.0) (2026-10-05)


### Features

* **web:** add directory map review and coloured memory badges ([9e6e9b5](https://github.com/cmdaltctr/omms/commit/9e6e9b514372998ca7911866bc439a754237e164))
* **web:** add directory map review and coloured memory badges ([2653d8f](https://github.com/cmdaltctr/omms/commit/2653d8f98b17e1d201e6641109c02a0e2d0e71de))


### Documentation

* **openspec:** plan smart resolve and memory badges ([a9422bd](https://github.com/cmdaltctr/omms/commit/a9422bdff6a5167491e3c3beb1cf69f63cc2d261))

## [4.7.0](https://github.com/cmdaltctr/omms/compare/v4.6.0...v4.7.0) (2026-10-05)


### Features

* add memory context controls ([#95](https://github.com/cmdaltctr/omms/issues/95)) ([78f2a70](https://github.com/cmdaltctr/omms/commit/78f2a705551875b9159ac43dda9625d88dccfd1c))

## [4.6.0](https://github.com/cmdaltctr/omms/compare/v4.5.0...v4.6.0) (2026-10-04)


### Features

* colour the OMMS label in the Claude Code prompt footer ([0aeec03](https://github.com/cmdaltctr/omms/commit/0aeec0330ba4753d835c7ec0c06eea35a2b8daa9))

## [4.5.0](https://github.com/cmdaltctr/omms/compare/v4.4.2...v4.5.0) (2026-10-04)


### Features

* **web:** apply warm design and accessible shared controls ([178dc8d](https://github.com/cmdaltctr/omms/commit/178dc8d45046f63aee0c4f24f70e2c9901a7ae16))
* **web:** apply warm design and accessible shared controls ([3f4df6b](https://github.com/cmdaltctr/omms/commit/3f4df6b47f15ccde96ba96158d74ff7b8172066c))


### Bug Fixes

* **claude-code:** fetch the stable plugin through HTTPS ([88dd744](https://github.com/cmdaltctr/omms/commit/88dd744fb6fa79c7ad84d3d38cbfc913ee242014))
* **claude-code:** fetch the stable plugin through HTTPS ([dd68ec4](https://github.com/cmdaltctr/omms/commit/dd68ec4b812ceff7535ba0763ee0465959dff17b))


### Documentation

* add canary comparison and JIT control correction to TDR-030 ([562573a](https://github.com/cmdaltctr/omms/commit/562573abc91c712efa6eaefb0da822deb471818e))
* clarify browser runner requirements after review ([18431e6](https://github.com/cmdaltctr/omms/commit/18431e644455ac911b42d8267ffea33706cee253))
* **web:** record design decision and archive verified trial ([f61b6b4](https://github.com/cmdaltctr/omms/commit/f61b6b41ce408d42a3a5214f1601e5265a975fa3))

## [4.4.2](https://github.com/cmdaltctr/omms/compare/v4.4.1...v4.4.2) (2026-10-04)


### Bug Fixes

* **claude-code:** pin plugin installs to npm-approved releases ([6300b0d](https://github.com/cmdaltctr/omms/commit/6300b0d1de37dad248a479f9214e8ba4e66a1690))
* **claude-code:** pin plugin installs to npm-approved releases ([0d3bf5f](https://github.com/cmdaltctr/omms/commit/0d3bf5f5f948e4a727e487b9bc203460509a7f89))
* **claude-code:** restrict channel runs to main ([0128256](https://github.com/cmdaltctr/omms/commit/0128256943c813d25cf26048c688d3db184a89e9))


### Documentation

* keep the main checkout on main and do each change in a sibling worktree ([ae930f2](https://github.com/cmdaltctr/omms/commit/ae930f21eddc96c5875855f698a7c8007da55a75))
* keep the main checkout on main and do each change in a sibling worktree ([47ce913](https://github.com/cmdaltctr/omms/commit/47ce913c2a28676957afe0c14c0a94596496c1f5))
* **openspec:** propose claude-plugin-stable-channel ([9927e3d](https://github.com/cmdaltctr/omms/commit/9927e3dc7ff5ab2a9273f618cd6f887d28a185eb))
* **tdr:** say where each failure in TDR-026 was seen ([1aba1a9](https://github.com/cmdaltctr/omms/commit/1aba1a9f25c4658fc4002f04ffaa85daa5858060))

## [4.4.1](https://github.com/cmdaltctr/omms/compare/v4.4.0...v4.4.1) (2026-10-03)


### Bug Fixes

* **tests:** keep the status hand-off test off the network, show lock-test errors ([29712dd](https://github.com/cmdaltctr/omms/commit/29712ddfdbfd14a82f2af0f71b9f3051c2970106))
* **tests:** make the launcher tests run on Windows ([1592ee8](https://github.com/cmdaltctr/omms/commit/1592ee8c7dd73c1886ae85ad66458f8bfa50411e))
* **tests:** pin the global-version tests to POSIX rules ([7755986](https://github.com/cmdaltctr/omms/commit/7755986600c502c995321e2d290d75e480dd6946))
* **tests:** pin the global-version tests to POSIX rules ([d8a2cc1](https://github.com/cmdaltctr/omms/commit/d8a2cc137f9e5f4417906b21d8a2bbe0eab963a7))
* **tests:** skip the POSIX symlink version test on Windows ([79e4bab](https://github.com/cmdaltctr/omms/commit/79e4bab9c38c6c2994fb172b278e28d5159f912e))
* **tests:** wait for the OpenCode web app check instead of a fixed 50 ms ([c130482](https://github.com/cmdaltctr/omms/commit/c130482021673b59d317a99af777195da5243692))

## [4.4.0](https://github.com/cmdaltctr/omms/compare/v4.3.3...v4.4.0) (2026-10-03)


### Features

* **claude-code:** run the hooks through the plugin launcher ([ad4ce98](https://github.com/cmdaltctr/omms/commit/ad4ce9831fcf56164a26de7ed63bacad6390fafc))
* **claude-code:** show an OMMS status line and newer-release notice ([1421ece](https://github.com/cmdaltctr/omms/commit/1421ecee20fdfe924fa936536a8b4cb2392713be))
* **claude-code:** show an OMMS status line and newer-release notice ([aeb3341](https://github.com/cmdaltctr/omms/commit/aeb33416a8d5e075747795df0fda121c716afa1b))
* **cli:** hand off to the newest recorded OMMS copy ([be0fe18](https://github.com/cmdaltctr/omms/commit/be0fe1806d0c854e49c59b1459ea9dd7d3a90bad))
* record the newest OMMS copy and add a launcher ([556be22](https://github.com/cmdaltctr/omms/commit/556be227b45ac6cbfb268b89bde35b2794fd61ff))
* record the OpenCode and Pi copy at host start ([3926c1a](https://github.com/cmdaltctr/omms/commit/3926c1a7d57afa8c3ec54e1bea9b64e642bb7f38))
* replace an older running web app at host start ([c343366](https://github.com/cmdaltctr/omms/commit/c343366b223372ba2c919d6c1de9bb4e2fa76e26))
* run the newest OMMS copy from every host ([45ca742](https://github.com/cmdaltctr/omms/commit/45ca7429889d57abe93d154b8a3702de8d92b105))
* **web:** read the global version from package.json ([22c8233](https://github.com/cmdaltctr/omms/commit/22c823339fb589faf86105d4867648bd0bf20946))
* **web:** run the login item through the fixed launcher ([ae37c35](https://github.com/cmdaltctr/omms/commit/ae37c35b010b3d4033c05e59bde29ce486c7c053))


### Bug Fixes

* address review findings on the newest-copy runtime ([f3adc7d](https://github.com/cmdaltctr/omms/commit/f3adc7d59f7d58ed6dd6bc5a1c99ce4d7a4e02ba))
* **claude-code:** run the launcher's npx fallback from the temp folder ([082dfce](https://github.com/cmdaltctr/omms/commit/082dfce09d773b8263ae8f5211fdf039e25d791d))
* **claude-code:** show the status line while the launcher runs, fix doc links ([d651cc6](https://github.com/cmdaltctr/omms/commit/d651cc61688a44dccb57ef292575379e358b835f))
* find the global install above Homebrew's Cellar folder ([aa621a5](https://github.com/cmdaltctr/omms/commit/aa621a50e5bcc4d0b785e13cfae63a1b137c6c38))
* **launcher:** do not throw on import when argv[1] cannot be resolved ([7fae266](https://github.com/cmdaltctr/omms/commit/7fae266b518a2e0609940522130a2f94cce421ba))


### Documentation

* document OMMS_DISABLE_RUNTIME_RECORD and finish the live check task ([a558df7](https://github.com/cmdaltctr/omms/commit/a558df723ccffa2565233411df55b23e8390c2ef))
* explain the newest-copy runtime and add ADR-018 ([e3ceaf9](https://github.com/cmdaltctr/omms/commit/e3ceaf9c588e30ac48730b1794c6e6259ccd0d04))
* **openspec:** archive newest-copy-runtime and sync its specs ([405efb7](https://github.com/cmdaltctr/omms/commit/405efb71af3fea5c717a187598eb2bb7dec074a4))
* **openspec:** build claude-code-status-line on the newest-copy runtime ([1224616](https://github.com/cmdaltctr/omms/commit/1224616aa070666cbd0a417b2eda2291d6ce0f9a))
* **openspec:** fix status-line timeout state and test gaps ([e2b55c1](https://github.com/cmdaltctr/omms/commit/e2b55c1332e9de3fcc56e49fdbf2d314bb6f2ea5))
* **openspec:** propose claude-code-status-line ([5e55707](https://github.com/cmdaltctr/omms/commit/5e55707d162edc708d0aa273f27d5d8f9f23afb5))
* **openspec:** propose newest-copy-runtime ([1ed39a0](https://github.com/cmdaltctr/omms/commit/1ed39a0a0b66b871f9974e5d689caab46f49a62b))

## [4.3.3](https://github.com/cmdaltctr/omms/compare/v4.3.2...v4.3.3) (2026-10-02)


### Bug Fixes

* **web:** put API tokens in its own settings card ([26f2bb4](https://github.com/cmdaltctr/omms/commit/26f2bb45f02597103486e641e9804195aafe6bb8))
* **web:** put API tokens in its own settings card ([92625fa](https://github.com/cmdaltctr/omms/commit/92625fa527bf74d70f5a675398b121cf5d870610))

## [4.3.2](https://github.com/cmdaltctr/omms/compare/v4.3.1...v4.3.2) (2026-10-02)


### Bug Fixes

* **test:** build the TUI entry from a native path on Windows ([f3428a4](https://github.com/cmdaltctr/omms/commit/f3428a4f03baf6f640c3fb6ab34dbe0a857de0b7))
* **test:** build the TUI entry from a native path on Windows ([3c0e5b9](https://github.com/cmdaltctr/omms/commit/3c0e5b946d4cf77a0866e9b83bb030bb5a35b844))

## [4.3.1](https://github.com/cmdaltctr/omms/compare/v4.3.0...v4.3.1) (2026-10-02)


### Bug Fixes

* **opencode:** load the TUI footer from an npm install ([0c4e70f](https://github.com/cmdaltctr/omms/commit/0c4e70f605372e4e9179a29ffee9126b5539f564))
* **opencode:** load the TUI footer from an npm install ([c1b207e](https://github.com/cmdaltctr/omms/commit/c1b207eff901c702dd2c016dd65ecfd739bcb4da))


### Documentation

* explain Claude Code updates and OpenCode cli.json ([5119484](https://github.com/cmdaltctr/omms/commit/5119484fbf94212cf117e2d436b90b410dcf2caf))
* note Claude Code auto-update in the update summary ([cc8a99d](https://github.com/cmdaltctr/omms/commit/cc8a99deed330b47a122a6c6648c2857fba122ab))

## [4.3.0](https://github.com/cmdaltctr/omms/compare/v4.2.0...v4.3.0) (2026-10-02)


### Features

* **opencode:** footer status and update notice; login item keeps the newest copy ([441fcc9](https://github.com/cmdaltctr/omms/commit/441fcc906ea6e1777dc9c86e5be5816e689388c9))
* **opencode:** footer status, update notice and newest-copy login item ([a6e4703](https://github.com/cmdaltctr/omms/commit/a6e4703575f6b27d97506f2f49f35edcc2fe53a1))


### Bug Fixes

* address OpenCode status and login-item review findings ([0633bb4](https://github.com/cmdaltctr/omms/commit/0633bb42baa49a8588502b473fe4ba1826971e84))


### Documentation

* add ADR-017 and TDR-022 for OpenCode status and the login item copy ([1f77eeb](https://github.com/cmdaltctr/omms/commit/1f77eeb4bc5836a85448ddde73d6e4e047208ba0))
* **openspec:** record and archive the opencode-status-and-updates change ([c624bf0](https://github.com/cmdaltctr/omms/commit/c624bf02faac5ce3051e0ee8a13b28918e6ee75b))

## [4.2.0](https://github.com/cmdaltctr/omms/compare/v4.1.0...v4.2.0) (2026-10-01)


### Features

* **web:** clearer Settings, profile identity, and Pi backfill outside Pi ([602511b](https://github.com/cmdaltctr/omms/commit/602511b1c9d8871ea15dba9d10832e362fdd8283))
* **web:** clearer Settings, profile identity, and Pi backfill outside Pi ([7ea6729](https://github.com/cmdaltctr/omms/commit/7ea672935f0c6a532629398b4a9eb7cd18e55626))

## [4.1.0](https://github.com/cmdaltctr/omms/compare/v4.0.1...v4.1.0) (2026-10-01)


### Features

* new logo and a Settings tree in the sidebar ([f5dea68](https://github.com/cmdaltctr/omms/commit/f5dea6897fce6bdda18eed89087c2e108262d1bf))

## [4.0.1](https://github.com/cmdaltctr/omms/compare/v4.0.0...v4.0.1) (2026-10-01)


### Bug Fixes

* close catch-up lease test databases before Windows cleanup ([48b86c3](https://github.com/cmdaltctr/omms/commit/48b86c3dc64558d6518e8a29635f9324596b9c6e))
* close prompt learning test database before Windows cleanup ([604d484](https://github.com/cmdaltctr/omms/commit/604d484d904621c61f937c93609421c0e8e52a76))
* stabilise release smoke tests across platforms ([3ca5530](https://github.com/cmdaltctr/omms/commit/3ca55302924a39f89ab71ffb4044f7580d7729ff))
* stabilise snapshot reuse and package smoke tests ([36f0981](https://github.com/cmdaltctr/omms/commit/36f098122e8573aa31bdb4a208fa367d1d749369))

## [4.0.0](https://github.com/cmdaltctr/omms/compare/v3.6.2...v4.0.0) (2026-10-01)


### ⚠ BREAKING CHANGES

* an embedding server without embeddingApiKey no longer receives OPENAI_API_KEY. Set "embeddingApiKey": "env://OPENAI_API_KEY" to keep it.
* webServerApiToken is imported once into the API token table as "from config file" with no expiry, then no longer read. Existing callers keep working. Create new tokens on the Settings page. A network-bound web app now starts only with an unexpired token or a browser password.

### Features

* settings keys and access, embedding changes, Claude Code health, and profile learning fixes ([0c3de91](https://github.com/cmdaltctr/omms/commit/0c3de91678a2cea5e13d02ce268ec8bc2a0d668f))


### Bug Fixes

* apply CodeRabbit review and restore docs and the OpenSpec archive ([8cf93ce](https://github.com/cmdaltctr/omms/commit/8cf93ce157df15f6e5f4e71057a8d06a3dc39fa9))

## [3.6.2](https://github.com/cmdaltctr/omms/compare/v3.6.1...v3.6.2) (2026-09-30)


### Bug Fixes

* expect the Windows session order in the Claude reader test ([8a63301](https://github.com/cmdaltctr/omms/commit/8a633019e85ceda56738c424e9aaede1c98ea77d))
* make the six-platform release smoke pass on Windows ([8b44988](https://github.com/cmdaltctr/omms/commit/8b449884fba2e7f25f339c4f77abf8306b7dfbb1))
* point the memory CLI test at its temporary home on Windows ([a5eec7d](https://github.com/cmdaltctr/omms/commit/a5eec7ddf463352dcb8db89939327bf61e8b484e))
* retry the web start lock replace while Windows holds it open ([380607e](https://github.com/cmdaltctr/omms/commit/380607e58210c568f33fee2928220b82cdccdd85))
* run the real-process web tests on Windows ([f3a0733](https://github.com/cmdaltctr/omms/commit/f3a07331fd6d9cd73273593d7368653f25d6a61b))

## [3.6.1](https://github.com/cmdaltctr/omms/compare/v3.6.0...v3.6.1) (2026-09-30)


### Bug Fixes

* make the release smoke tests pass on Windows and slow runners ([17cdedf](https://github.com/cmdaltctr/omms/commit/17cdedf7d8f011a8c7b5e76fafbd243474f249ca))
* make the release smoke tests pass on Windows and slow runners ([8327fdd](https://github.com/cmdaltctr/omms/commit/8327fdd8f55afa0bae45f66b8759830b8c8855b9))

## [3.6.0](https://github.com/cmdaltctr/omms/compare/v3.5.0...v3.6.0) (2026-09-30)


### Features

* add Claude Code host through hooks and the web app ([54f6b52](https://github.com/cmdaltctr/omms/commit/54f6b52fecc5212705659d3b624e7496766db73b))
* add Claude Code host through hooks and the web app ([88fe00c](https://github.com/cmdaltctr/omms/commit/88fe00cfaab828531ce09db984c5b8433c373ace))
* one shared web app for every host, with Restart and Stop ([91f7457](https://github.com/cmdaltctr/omms/commit/91f74578d19b3156b75b85192ea0e4268338387c))
* run one shared web app for every host, with Restart and Stop ([f48b205](https://github.com/cmdaltctr/omms/commit/f48b205bd3f0c768a590ca2673ac2eb9d7c473f2))
* set the Claude Code folder on the Settings page ([3b97eb2](https://github.com/cmdaltctr/omms/commit/3b97eb2eae345dc404c38f66ced1e94d96ef8b25))
* set the Claude Code folder on the Settings page ([c6201da](https://github.com/cmdaltctr/omms/commit/c6201da361290d95ae21290530053f8bc4bfbf47))
* **web:** hand the port to the newer version on web install ([2a8dd86](https://github.com/cmdaltctr/omms/commit/2a8dd86f27c9e4987e279f6511c7f35ba2bf08f7))
* **web:** hand the port to the newer version on web install ([fc68b5d](https://github.com/cmdaltctr/omms/commit/fc68b5dda77d47e4ce6bb05c704b450242984632))


### Bug Fixes

* address review feedback on the Claude Code host ([de4d604](https://github.com/cmdaltctr/omms/commit/de4d6042919007c96af1567c4232b9266fa9f5b2))
* address review on the Claude Code folder setting ([0923b3c](https://github.com/cmdaltctr/omms/commit/0923b3c59eaea77ffc24b51ca1abd547b33a26f3))
* atomic stale-lock takeover, and keep serving when a restart copy fails ([c21601f](https://github.com/cmdaltctr/omms/commit/c21601fab9fe1dcb0d4b091f73073b9998741381))
* check the shared web app in Pi without webServerAutoStart, and run one power action at a time ([79f3d4c](https://github.com/cmdaltctr/omms/commit/79f3d4cd3e062da17aa65b74cbd5ac9ba1e09f7b))
* keep the Claude plugin manifest in release-please format ([17a4834](https://github.com/cmdaltctr/omms/commit/17a483417eda0bef6b753026c62276027db49e05))
* keep the Claude plugin manifest in release-please format ([85421d4](https://github.com/cmdaltctr/omms/commit/85421d40e866e62715c4a5455b29cc05c399fe7e))
* make Claude discovery without a root follow the claudeConfigDir setting ([ba8af28](https://github.com/cmdaltctr/omms/commit/ba8af28970300a5e4f471b89f31f1fe3c2cc6147))
* match the projects folder by letter case on disk ([b5cea33](https://github.com/cmdaltctr/omms/commit/b5cea33611da037dcbb47ea2a1cbb0f92de40b0f))
* restrict the capture route to Claude Code transcripts ([b739828](https://github.com/cmdaltctr/omms/commit/b7398282467d07bcbbcb364469a2a4c20b3ff85b))
* restrict the capture route to Claude Code transcripts ([8f7cedd](https://github.com/cmdaltctr/omms/commit/8f7cedd444db5db5371d36cc4bf06c6ea1690047))
* show memory type in search and list output ([a43cddd](https://github.com/cmdaltctr/omms/commit/a43cdddb563b63b2e3cbbbcdbe3bf8b9c2814882))
* show memory type in search and list output ([9df79c6](https://github.com/cmdaltctr/omms/commit/9df79c6afa09ff6b20c68c3f8a4706b92570b206))
* take over a stale web start lock atomically, and keep serving when a restart copy fails ([41153cc](https://github.com/cmdaltctr/omms/commit/41153ccabbedbc5afc00644e025f9d0fb6f9a50a))
* wait for the Node listen result before the web app owns its port, so a ([88fe00c](https://github.com/cmdaltctr/omms/commit/88fe00cfaab828531ce09db984c5b8433c373ace))
* **web:** take over the port under Node when another web app holds it ([e1aa8eb](https://github.com/cmdaltctr/omms/commit/e1aa8eb5c42cb4eade17414cbd104d9569f27187))
* **web:** take over the port under Node when another web app holds it ([d5829d1](https://github.com/cmdaltctr/omms/commit/d5829d16cdf14a6a04f87349f614d9d34f7f3ee2))


### Documentation

* note that a Claude Code hook can start the web app [skip ci] ([8dd32b3](https://github.com/cmdaltctr/omms/commit/8dd32b36efa03eae7abdb7f25c3e72d0f93fbc3e))
* note that the hook uses only the configured web port ([6a1226a](https://github.com/cmdaltctr/omms/commit/6a1226aa08f62d04fcb78a5a358d4d39d67af7b8))
* **openspec:** propose web-power-button and ADR-014 ([9114619](https://github.com/cmdaltctr/omms/commit/911461943751977fdb0dfad162db93eae7d11ad1))
* **openspec:** propose web-version-handover ([45c2433](https://github.com/cmdaltctr/omms/commit/45c2433b25352bbd49af7f640285d037398e0151))
* say only OpenCode runs a web server inside its session ([373dce6](https://github.com/cmdaltctr/omms/commit/373dce611dbedc90a16c7265433062107fbf1d12))

## [3.5.0](https://github.com/cmdaltctr/omms/compare/v3.4.2...v3.5.0) (2026-09-28)


### Features

* list OpenCode models in the standalone web app ([24e262b](https://github.com/cmdaltctr/omms/commit/24e262ba3fe1509fa27b4b5fe676b19ad90fda4d))
* list OpenCode models in the standalone web app ([123b650](https://github.com/cmdaltctr/omms/commit/123b650ed41f66c1f377b917bac4fadcc919a5b5))
* retry failed live captures from a queue on both hosts ([8fdbe15](https://github.com/cmdaltctr/omms/commit/8fdbe1594a79674f75c892d9033dc9c58b70d173))
* retry failed live captures from a queue on both hosts ([5afbcf5](https://github.com/cmdaltctr/omms/commit/5afbcf523850e25e4cf85ce65d30ba94f38b7d16))


### Bug Fixes

* queue only unreachable-model failures and keep live retry claims ([d7038e9](https://github.com/cmdaltctr/omms/commit/d7038e96cca6b25d89746ecce9a5f37c419963b3))
* **web:** bracket IPv6 hosts in the dashboard URL ([ab39a37](https://github.com/cmdaltctr/omms/commit/ab39a37ac5ea87fbb4cdff6d74e2aa43f384b6d4))
* **web:** bracket IPv6 hosts in the web server URL ([ac64ef6](https://github.com/cmdaltctr/omms/commit/ac64ef6ebde29b6778ce111041a8f233636a7f58))
* **web:** print dashboard URL and use a stable Node path for the login item ([5ee203c](https://github.com/cmdaltctr/omms/commit/5ee203c5d1fe2406d9d375dfddb6ba61d916333c))
* **web:** print dashboard URL and use a stable Node path for the login item ([b088f81](https://github.com/cmdaltctr/omms/commit/b088f81d049e22a59fc446b9c9f447780d3f9385)), closes [#43](https://github.com/cmdaltctr/omms/issues/43)


### Documentation

* **ci:** say how to recover when a release merge starts no Release run ([50e4c96](https://github.com/cmdaltctr/omms/commit/50e4c969a9592f098b631df6d8e80a2938a4f168))
* **ci:** say how to recover when a release merge starts no Release run ([866062b](https://github.com/cmdaltctr/omms/commit/866062b34283dba46af0266ac038f8c140b82e00))

## [3.4.2](https://github.com/cmdaltctr/omms/compare/v3.4.1...v3.4.2) (2026-09-28)


### Bug Fixes

* **ci:** allow 30 seconds per test on Windows ([674c33d](https://github.com/cmdaltctr/omms/commit/674c33d0cd654f0af3e69bc73dfcd9d1f0162f83))
* **test:** allow 30 seconds for profile tool runtime tests ([4c8b099](https://github.com/cmdaltctr/omms/commit/4c8b099b5f83c242d5ae02163d64de6bd6ccf618))
* **test:** compare the saved key path as JSON on Windows ([2906c78](https://github.com/cmdaltctr/omms/commit/2906c78b8e76ead43043acafcc5cde7c4a3063d3))
* **test:** compare the saved key path as JSON on Windows ([c8b566c](https://github.com/cmdaltctr/omms/commit/c8b566c67b64af7fb2361ddddf52e536e3ce4c4a))

## [3.4.1](https://github.com/cmdaltctr/omms/compare/v3.4.0...v3.4.1) (2026-09-28)


### Bug Fixes

* **test:** tolerate a locked temp folder on Windows in map suggestion tests ([a04b5be](https://github.com/cmdaltctr/omms/commit/a04b5be5bb4548113e47e1a74c29c087205619f5))
* **test:** tolerate a locked temp folder on Windows in map suggestion tests ([8bf3482](https://github.com/cmdaltctr/omms/commit/8bf34823e7bfd50d3261ef824972958b253aac7a))

## [3.4.0](https://github.com/cmdaltctr/omms/compare/v3.3.1...v3.4.0) (2026-09-28)


### Features

* external API, saved directory maps, and import progress ([cbf2fec](https://github.com/cmdaltctr/omms/commit/cbf2fec739a235526ad84f30614f24a41ea3e151))
* external API, saved directory maps, and import progress ([8d09784](https://github.com/cmdaltctr/omms/commit/8d0978419381e4cf41412d2fcb530eb418c9f218))


### Bug Fixes

* address review findings in backfill controls, maps, and key files ([2ee8061](https://github.com/cmdaltctr/omms/commit/2ee8061b4aa2df1b2bd21d839933db6b7d8542cc))
* **opencode:** keep profile fallback and import model registry ready ([c847d3b](https://github.com/cmdaltctr/omms/commit/c847d3b43655939ca98db55c68ff51d386fbb91d))
* **web:** address review findings in the explorer and Settings page ([dbeb25b](https://github.com/cmdaltctr/omms/commit/dbeb25b03158cb0f9da1e19b7154380a3bdbdc23))
* **web:** save migrated tags and vectors in one update ([e95d1c7](https://github.com/cmdaltctr/omms/commit/e95d1c7c3960c52c7104b319c2ff86161eb13af7))
* **web:** tag migration touches only untagged memories ([72d1722](https://github.com/cmdaltctr/omms/commit/72d1722bcac25f484376bd95a0ff11752a9f7f37))


### Documentation

* archive a completed OpenSpec change before opening its pull request ([b77ae14](https://github.com/cmdaltctr/omms/commit/b77ae14b0de466fd4b4eca1ea9c10278415de105))
* archive auto-backfill-and-web-autostart OpenSpec change ([f242b65](https://github.com/cmdaltctr/omms/commit/f242b65df17e81de7bf1c44350d633f6e46f83f4))
* archive auto-backfill-and-web-autostart OpenSpec change ([290ca79](https://github.com/cmdaltctr/omms/commit/290ca7925c644f4ac1eb4c134355c6d7ca632529))
* **openspec:** archive external-api-backfill-maps-progress ([e71e8f1](https://github.com/cmdaltctr/omms/commit/e71e8f11d0d53010fa0d752d99272397e2e36a7e))
* **openspec:** propose moving OpenCode model code into its adapter ([148658d](https://github.com/cmdaltctr/omms/commit/148658dd17a7277a834f495e57462241d8a2851b))
* settings page guide and plain-language docs audit ([56cc36a](https://github.com/cmdaltctr/omms/commit/56cc36a92119a2b0d608c493acf6a53d7201d772))
* settings page guide, docs audit, and OpenSpec archive ([751d12b](https://github.com/cmdaltctr/omms/commit/751d12b73a05c49718e35cb7a0d267ead87105ab))

## [3.3.1](https://github.com/cmdaltctr/omms/compare/v3.3.0...v3.3.1) (2026-09-27)


### Bug Fixes

* match native Windows import source paths ([c20930f](https://github.com/cmdaltctr/omms/commit/c20930f7d2260e4179423a6e70dbbf2652252a10))
* match Windows paths in web autostart tests ([96230f6](https://github.com/cmdaltctr/omms/commit/96230f60d6f07e3c4e4de243a6876fe0cac53011))
* protect capture traces with Windows ACLs ([a3ab30e](https://github.com/cmdaltctr/omms/commit/a3ab30e66882868ee9eaf3fb7f3426059e6eefcc))
* protect capture traces with Windows ACLs ([1eb4d22](https://github.com/cmdaltctr/omms/commit/1eb4d2291b9917ae5d150bdae66c1386647f01d2))
* reject foreign trace owners and secure retained files ([782fd7d](https://github.com/cmdaltctr/omms/commit/782fd7d6ed3e53ec716b0934a9eef6dcf958c57e))
* restore Windows release smoke tests ([84eac3d](https://github.com/cmdaltctr/omms/commit/84eac3d99e0c5e9453ce105d8a2988fd38e1995c))
* run Windows Git wrapper test without a shell ([532b0b1](https://github.com/cmdaltctr/omms/commit/532b0b1fd26171d46db68f70c16bde22b748bea8))

## [3.3.0](https://github.com/cmdaltctr/omms/compare/v3.2.0...v3.3.0) (2026-09-27)


### Features

* enable automatic history backfill and login web app ([00a6195](https://github.com/cmdaltctr/omms/commit/00a61951007b825895e81c44d5161432c72b5ab7))
* enable automatic history backfill and login web app ([00a6195](https://github.com/cmdaltctr/omms/commit/00a61951007b825895e81c44d5161432c72b5ab7))
* enable automatic history backfill and login web app ([cac7182](https://github.com/cmdaltctr/omms/commit/cac7182734a94a970cb3727f3528bafc15f8bcad))


### Bug Fixes

* **test:** give each isolated test run its own log directory ([e5952ca](https://github.com/cmdaltctr/omms/commit/e5952ca57238157fc6e7702116fe0e136f4c3585))
* **test:** keep test logs, traces, and migrations out of the real ~/.omms ([64105ee](https://github.com/cmdaltctr/omms/commit/64105eea3a47ac3b7e3d63ce70e2a770dbca15d6))
* **test:** keep test logs, traces, and migrations out of the real ~/.omms ([4f02673](https://github.com/cmdaltctr/omms/commit/4f026732e52943bfc06a60159bd6fa5981669777))


### Documentation

* propose automatic history backfill and starting the web app at login ([8f63529](https://github.com/cmdaltctr/omms/commit/8f6352928e17ebd56f8e75cb2aae4cf8a9809258))

## [3.2.0](https://github.com/cmdaltctr/omms/compare/v3.1.1...v3.2.0) (2026-09-27)


### Features

* log every capture attempt and add opt-in capture traces ([fbfffaf](https://github.com/cmdaltctr/omms/commit/fbfffafff6a4c2f9d19a3c01242d5f39b4f43772))
* log every capture attempt and add opt-in capture traces ([5d85f99](https://github.com/cmdaltctr/omms/commit/5d85f993263cf18305731b5b70d21549c15d2691))
* **web:** add a Settings page for models, diagnostics, health, imports, and logs ([e4c7d21](https://github.com/cmdaltctr/omms/commit/e4c7d215ed75cb353393fa20cb34a7975783ef41))
* **web:** choose the language from a sidebar menu ([d4eb823](https://github.com/cmdaltctr/omms/commit/d4eb823811209707c84086478067969703f014e9))
* **web:** Settings page with session-first imports, and a language menu ([08c7aaa](https://github.com/cmdaltctr/omms/commit/08c7aaae46bd6d830960fb293ffd3e8903efdd82))


### Bug Fixes

* address review findings on capture traces and v2 idle events ([a5a74c7](https://github.com/cmdaltctr/omms/commit/a5a74c74a5796a3fa6a7e91fdf708e638c304b13))
* address review findings on web settings, imports, and the language menu ([fed0554](https://github.com/cmdaltctr/omms/commit/fed0554100e0bd8eef202e7e397e593e373a5696))
* **opencode:** list OpenCode models on the Settings page under the v2 plugin ([a694124](https://github.com/cmdaltctr/omms/commit/a69412498240a9343e72f02f07e4b3f324e2c3d3))
* **opencode:** start v2 capture on session.execution.succeeded, since OpenCode 2.0.14 no longer emits session.idle ([5d85f99](https://github.com/cmdaltctr/omms/commit/5d85f993263cf18305731b5b70d21549c15d2691))
* **opencode:** use the v2 plugin's session client for structured output when no server URL is known ([5d85f99](https://github.com/cmdaltctr/omms/commit/5d85f993263cf18305731b5b70d21549c15d2691))
* **pi:** ask the capture model for a single JSON object; the prompt never did, so models answered in key="value" form ([5d85f99](https://github.com/cmdaltctr/omms/commit/5d85f993263cf18305731b5b70d21549c15d2691))
* problems found testing 3.2.0-next against real OpenCode and Pi ([d3c8e2d](https://github.com/cmdaltctr/omms/commit/d3c8e2ddc52a2bb9db1cbbb7cf12a90bc8c4f149))
* stop provider error logs from quoting model replies ([5d85f99](https://github.com/cmdaltctr/omms/commit/5d85f993263cf18305731b5b70d21549c15d2691))
* **web:** ignore stale settings reads and never republish a pre-save snapshot ([442986b](https://github.com/cmdaltctr/omms/commit/442986befb9bf8527a04bcbc35a200e8b484cf62))
* **web:** make trace deletion, cross-section saves, and deep Pi folders work ([3245dd6](https://github.com/cmdaltctr/omms/commit/3245dd63ef90c0792e8846b3adc308d6d1f43f7e))


### Documentation

* add the log section, save conflicts, and project trace opt-out to the web-settings proposal ([a5a74c7](https://github.com/cmdaltctr/omms/commit/a5a74c74a5796a3fa6a7e91fdf708e638c304b13))
* add the web-settings proposal and the CLAUDE.md link to AGENTS.md ([4c32fb7](https://github.com/cmdaltctr/omms/commit/4c32fb7bd28aaa2b62ffd07861ce1f49090d7f20))
* archive the capture-diagnostics change and sync its specs ([6e4301b](https://github.com/cmdaltctr/omms/commit/6e4301b975426b78392a0034b3efcc517eaf6e2c))
* archive the capture-diagnostics change and sync its specs ([4250195](https://github.com/cmdaltctr/omms/commit/42501956512d7f206071e3c746d171ef3571827c))
* archive the release-publishing change after the first CI release ([021ca6b](https://github.com/cmdaltctr/omms/commit/021ca6bf2a0df4bc49602dfed1842b9654b5771d))
* archive the release-publishing change after the first CI release ([ba94ce8](https://github.com/cmdaltctr/omms/commit/ba94ce8eb25c8f466cb5e0d4a5470db30ab01e51))
* archive the web-settings and select-language-from-menu changes and sync their specs ([105688f](https://github.com/cmdaltctr/omms/commit/105688ffffc7d2b8493340198301e74988bedc8a))
* record how release tasks 3.2 and 6.4 were verified ([fcc8c88](https://github.com/cmdaltctr/omms/commit/fcc8c88b8bb5696103be7fe01d890540d6c9f75c))

## [3.1.1](https://github.com/cmdaltctr/omms/compare/v3.1.0...v3.1.1) (2026-09-26)


### Bug Fixes

* **import:** never fail an OpenCode import on Windows temp-copy cleanup ([007c28e](https://github.com/cmdaltctr/omms/commit/007c28e7c76870e18de4b9c9359762ebf202c4e7))
* **test:** tolerate late Windows file locks when removing CLI temp dirs ([d2e4c45](https://github.com/cmdaltctr/omms/commit/d2e4c45d7a569d5259a59b896213d2fc0a3e7b59))
* **test:** tolerate late Windows file locks when removing CLI temp dirs ([a9e2c57](https://github.com/cmdaltctr/omms/commit/a9e2c57f8227a0006d8c5cadeba565918fce7e01))

## [3.1.0](https://github.com/cmdaltctr/omms/compare/v3.0.0...v3.1.0) (2026-09-26)


### Features

* **import:** rebuild agent history into shared memory ([8750dfd](https://github.com/cmdaltctr/omms/commit/8750dfd51041d8933e4cdcd723193840a6c4fc01))
* **import:** rebuild agent history into shared memory ([f3418ee](https://github.com/cmdaltctr/omms/commit/f3418ee83b91ddc477390f173b9c2dddb65664af))
* run history imports in-session and share one live-model rule ([583ac2a](https://github.com/cmdaltctr/omms/commit/583ac2ac0519b1b21df0debb7c338dc483b5e508))


### Bug Fixes

* **cli:** run the bin through node_modules/.bin symlinks ([ddde281](https://github.com/cmdaltctr/omms/commit/ddde281638af55ef93b7c5e682c0f6cd00ed1a24))
* **import:** address review findings for history import ([d64d6ab](https://github.com/cmdaltctr/omms/commit/d64d6abfcdcaa49b9c3449d65065626e17dcee62))
* **import:** keep dry-run ledger lookups read-only ([3cc027a](https://github.com/cmdaltctr/omms/commit/3cc027a013b674b17c882f78f2fa5343d9070029))
* **import:** log import report counts, never prompt previews ([f79bf0d](https://github.com/cmdaltctr/omms/commit/f79bf0dfeab3023fdbf38328719dbbab009e8ea2))
* **import:** skip already-imported prompts in the dry-run profile count ([d3a0ae4](https://github.com/cmdaltctr/omms/commit/d3a0ae4c5df3fb1768d6fe8661e0bdec192afb94))


### Documentation

* shorten the README and add guides, CONTRIBUTING and AGENTS rules ([34ce551](https://github.com/cmdaltctr/omms/commit/34ce551ca8b346a3a4781986f51da1b006950eb6))
* track OpenSpec changes, specs and decision records ([375b559](https://github.com/cmdaltctr/omms/commit/375b5590d2e62d60a7bf49b296cee3d5acb9b9b4))

## 3.0.0

First release published to npm as `om-memory-system` (the product is still called omms): a fork of [`opencode-mem`](https://github.com/tickernelz/opencode-mem) with a native OpenCode v2 plugin, a Pi extension sharing one memory store, and the memory explorer web UI.
