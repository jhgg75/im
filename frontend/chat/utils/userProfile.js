const avatarSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
// Older WebViews still need to keep flags, combining marks and joined emoji together.
const initialFallback = /^(?:\p{Regional_Indicator}{2}|.)(?:[\p{M}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]|\u200D.)*/su;

export function avatarInitial(name) {
    const value = name || '?';
    if (avatarSegmenter) return avatarSegmenter.segment(value).containing(0).segment;
    return value.match(initialFallback)[0];
}

export function formatProfileRegion(profile = {}) {
    return [profile.country, profile.region].filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()).join(' · ');
}
