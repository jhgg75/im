export function formatProfileRegion(profile = {}) {
    return [profile.country, profile.region].filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()).join(' · ');
}
