// Every feature in FEATURES.md is still in the code (the kit's features-check.mjs).
import { checkFeatures } from '#kit/features-check.mjs';
checkFeatures(new URL('..', import.meta.url));
