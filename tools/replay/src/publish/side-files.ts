// The side files' version: what a published recording holds besides its stream (the
// statistics and cameras, the asset list, the thumbnail, the players' cursors, the phone
// textures and the publish manifest's summary). It is part of the key's hash, so a change
// to how a side file is made gives a new folder beside the old one: nothing published is
// overwritten and no cached copy goes stale.
//
// side-files.test.ts records a fingerprint of the writers' sources (side-file-writers.ts)
// with this version; when a writer changes, the test fails until the version is raised (its
// output changes) or the new fingerprint is recorded (it does not).

/** Raise it when a side file's content changes for the same replay. */
export const SIDE_FILES_VERSION = 4;
