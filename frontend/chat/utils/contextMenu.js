const edge = 8;
const space = 8;
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

export function locateContextMenu(component, selector, actions, { grid, point, alignEnd, bottomInset = 0 } = {}) {
    const layout = (bounds, anchor) => {
        if (!bounds || !anchor) return null;

        const maxWidth = bounds.width - edge * 2;
        const columns = grid ? Math.min(actions.length, 5, Math.max(1, Math.floor(maxWidth / 66))) : 1;
        const width = Math.min(maxWidth, grid ? Math.max(152, columns * 66 + 12) : 190);
        const height = Math.ceil(actions.length / columns) * (grid ? 60 : 36) + 12;
        const bottomLimit = Math.max(height + 2 * edge, bounds.height - bottomInset) - edge;
        const anchorMiddle = anchor.left - bounds.left + anchor.width / 2;
        const x = point ? point.x - bounds.left
            : grid ? anchorMiddle - width / 2
            : (alignEnd ? anchor.right - width : anchor.left) - bounds.left;
        const left = clamp(x, edge, maxWidth + edge - width);
        const below = point ? point.y - bounds.top + 3 : anchor.bottom - bounds.top + space;
        const above = (point ? point.y : anchor.top) - bounds.top - height - space;
        const canFitBelow = below + height <= bottomLimit;
        const aboveAnchor = !canFitBelow && above >= edge;
        const top = clamp(aboveAnchor ? above : below, edge, bottomLimit - height);

        return {
            actions,
            grid,
            aboveAnchor,
            style: {
                left: `${left}px`,
                top: `${top}px`,
                width: `${width}px`,
                '--context-columns': columns,
                '--context-arrow-offset': `${clamp(anchorMiddle - left, 16, width - 16)}px`
            }
        };
    };

    // #ifdef H5
    const root = component.$el;
    return Promise.resolve(layout(root?.getBoundingClientRect(), root?.querySelector(selector)?.getBoundingClientRect()));
    // #endif
    // #ifndef H5
    return new Promise((resolve) => {
        const viewport = uni.getSystemInfoSync();
        const query = uni.createSelectorQuery().in(component);
        query.select(selector).boundingClientRect();
        query.exec(([anchor]) => resolve(layout({
            left: 0,
            top: 0,
            width: viewport.windowWidth,
            height: viewport.windowHeight
        }, anchor)));
    });
    // #endif
}

export function isTouchContext(event) {
    return event.pointerType === 'touch' || !!event.sourceCapabilities?.firesTouchEvents;
}
