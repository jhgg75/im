export const momentAudienceModes = [
    { value: 0, title: '好友可见', description: '所有未拉黑的双向好友可见' },
    { value: 1, title: '仅自己', description: '只有自己可以查看' },
    { value: 2, title: '部分可见', description: '仅选中的好友可以查看' },
    { value: 3, title: '不给谁看', description: '选中的好友不可查看' }
];

export function momentAudienceLabel(visibility) {
    return momentAudienceModes.find(mode => mode.value === Number(visibility))?.title || '好友可见';
}

export function canViewMomentDraft(options, userId) {
    const selected = (options.audienceUsers || []).some(user => user.userId === userId);
    return Number(options.visibility) === 0 || Number(options.visibility) === 2 && selected || Number(options.visibility) === 3 && !selected;
}

export function momentAudiencePayload(options) {
    const visibility = Number(options.visibility);
    const audienceUserIds = [...new Set((options.audienceUsers || []).map(user => user.userId))];
    const mentionUserIds = [...new Set((options.mentionUsers || []).map(user => user.userId))];
    if (![0, 1, 2, 3].includes(visibility)) throw Error('请选择有效的可见范围');
    if ([2, 3].includes(visibility) && !audienceUserIds.length) throw Error('请至少选择一位好友');
    if (audienceUserIds.length > 500 || mentionUserIds.length > 20) throw Error('可见范围最多选择500位好友，提醒最多选择20位好友');
    if ((options.mentionUsers || []).some(user => !canViewMomentDraft(options, user.userId))) throw Error('提醒对象必须有权查看这条动态');
    return { visibility, audienceUserIds: [2, 3].includes(visibility) ? audienceUserIds : [], mentionUserIds };
}
