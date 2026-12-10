<template>
    <component :is="'div'" ref="editor" class="chat-composer-editor" role="textbox" aria-multiline="true" contenteditable="true" spellcheck="false" :data-empty="!currentText" @input="handleInput" @beforeinput="beforeInput" @keydown="handleKeydown" @focus="$emit('focus', $event)" @blur="handleBlur" @compositionstart="composing = true" @compositionend="compositionEnd" @paste="paste" @copy="copy" @cut="copy($event, true)" @drop="drop" />
</template>

<script>
import { splitEmojiText } from '@/utils/emoji.js';

function readText(root) {
    if (root.nodeType === Node.TEXT_NODE) return root.data;
    if (root.nodeType === Node.ELEMENT_NODE) {
        if (root.dataset.emoji) return root.dataset.emoji;
        if (root.tagName === 'BR') return root.dataset.editorTail ? '' : '\n';
    }
    let value = '';
    for (const child of root.childNodes) {
        const block = ['DIV', 'P'].includes(child.nodeName);
        if (block && value && !value.endsWith('\n')) value += '\n';
        value += readText(child);
        if (block && child.nextSibling && !value.endsWith('\n')) value += '\n';
    }
    return value;
}

export default {
    props: { value: { type: String, default: '' }, maxlength: { type: [Number, String], default: 1000 } },
    emits: ['input', 'focus', 'blur', 'keydown'],
    data() { return { currentText: '', composing: false, savedSelection: { start: 0, end: 0 }, history: [], historyIndex: -1 }; },
    watch: {
        value(value) {
            if (value !== this.currentText && !this.composing) {
                this.render(value, value.length, value.length);
                this.resetHistory();
            }
        }
    },
    mounted() {
        const editor = this.$refs.editor;
        // Keep the existing composer's text/selection contract for mentions and focus restoration.
        Object.defineProperties(editor, {
            value: { get: () => this.currentText },
            selectionStart: { get: () => this.selection().start },
            selectionEnd: { get: () => this.selection().end }
        });
        editor.setSelectionRange = (start, end) => this.setSelectionRange(start, end);
        this.render(this.value, this.value.length, this.value.length);
        this.resetHistory();
        this.selectionListener = () => {
            if (editor.contains(window.getSelection()?.anchorNode)) this.savedSelection = this.selection();
        };
        document.addEventListener('selectionchange', this.selectionListener);
    },
    beforeUnmount() { document.removeEventListener('selectionchange', this.selectionListener); },
    methods: {
        focus(options = { preventScroll: true }) { this.$refs.editor.focus(options); },
        clear() { this.composing = false; this.render('', 0, 0); this.resetHistory(); this.emitInput(); },
        selection() {
            const editor = this.$refs.editor;
            const selection = window.getSelection();
            if (!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return this.savedSelection;
            const range = selection.getRangeAt(0);
            const prefix = document.createRange();
            prefix.selectNodeContents(editor);
            prefix.setEnd(range.startContainer, range.startOffset);
            const start = readText(prefix.cloneContents()).length;
            prefix.setEnd(range.endContainer, range.endOffset);
            return { start, end: readText(prefix.cloneContents()).length };
        },
        setSelectionRange(start, end = start) {
            const editor = this.$refs.editor;
            const point = requested => {
                let offset = Math.max(0, Math.min(requested, this.currentText.length));
                for (let index = 0; index < editor.childNodes.length; index++) {
                    const node = editor.childNodes[index];
                    if (node.nodeType === Node.TEXT_NODE && offset <= node.length) return [node, offset];
                    const length = readText(node).length;
                    if (offset === 0) return [editor, index];
                    if (offset <= length) return [editor, index + 1];
                    offset -= length;
                }
                return [editor, editor.childNodes.length];
            };
            const range = document.createRange();
            range.setStart(...point(start)); range.setEnd(...point(end));
            const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
            this.savedSelection = { start, end };
        },
        render(value, start, end) {
            const editor = this.$refs.editor;
            const focused = document.activeElement === editor;
            const fragment = document.createDocumentFragment();
            for (const part of splitEmojiText(value)) {
                if (part.image) {
                    const image = document.createElement('img');
                    image.src = part.image; image.alt = part.text; image.dataset.emoji = part.text;
                    image.contentEditable = 'false'; image.draggable = false; image.className = 'composer-emoji';
                    fragment.appendChild(image);
                } else fragment.appendChild(document.createTextNode(part.text));
            }
            if (!value || value.endsWith('\n')) {
                const tail = document.createElement('br'); tail.dataset.editorTail = 'true'; fragment.appendChild(tail);
            }
            editor.replaceChildren(fragment);
            this.currentText = value;
            this.savedSelection = { start, end };
            if (focused) this.setSelectionRange(start, end);
        },
        emitInput() { this.$emit('input', { target: { value: this.currentText } }); },
        resetHistory() { this.history = [{ value: this.currentText, ...this.savedSelection }]; this.historyIndex = 0; },
        record() {
            if (this.history[this.historyIndex]?.value === this.currentText) return;
            this.history.splice(this.historyIndex + 1);
            this.history.push({ value: this.currentText, ...this.savedSelection });
            if (this.history.length > 100) this.history.shift();
            this.historyIndex = this.history.length - 1;
        },
        undo(redo = false) {
            const index = this.historyIndex + (redo ? 1 : -1);
            if (index < 0 || index >= this.history.length) return;
            this.historyIndex = index;
            const state = this.history[index]; this.render(state.value, state.start, state.end); this.emitInput();
        },
        handleInput() {
            const selection = this.selection();
            const raw = readText(this.$refs.editor);
            const value = raw.slice(0, Number(this.maxlength));
            if (this.composing) { this.currentText = value; this.emitInput(); return; }
            const expected = splitEmojiText(value).filter(part => part.image);
            const rendered = [...this.$refs.editor.querySelectorAll('img[data-emoji]')];
            const needsRender = raw !== value || rendered.length !== expected.length ||
                rendered.some((image, index) => image.dataset.emoji !== expected[index].text);
            if (needsRender) this.render(value, Math.min(selection.start, value.length), Math.min(selection.end, value.length));
            else { this.currentText = value; this.savedSelection = selection; }
            this.record(); this.emitInput();
        },
        compositionEnd() { this.composing = false; this.handleInput(); },
        handleBlur(event) { this.savedSelection = this.selection(); this.$emit('blur', event); },
        insertText(text) {
            const { start, end } = this.selection();
            const inserted = text.slice(0, Math.max(0, Number(this.maxlength) - this.currentText.length + end - start));
            const value = this.currentText.slice(0, start) + inserted + this.currentText.slice(end);
            this.focus(); this.render(value, start + inserted.length, start + inserted.length); this.record(); this.emitInput();
        },
        beforeInput(event) {
            if (['historyUndo', 'historyRedo'].includes(event.inputType)) { event.preventDefault(); this.undo(event.inputType === 'historyRedo'); }
        },
        handleKeydown(event) {
            if (event.isComposing || this.composing || event.keyCode === 229) return;
            this.$emit('keydown', event);
            if (event.defaultPrevented) return;
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); this.undo(event.shiftKey); return; }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); this.undo(true); return; }
            if (event.key === 'Enter') { event.preventDefault(); this.insertText('\n'); return; }
            if (!['Backspace', 'Delete'].includes(event.key)) return;
            const { start, end } = this.selection();
            if (start !== end) return;
            let offset = 0;
            for (const part of splitEmojiText(this.currentText)) {
                const next = offset + part.text.length;
                if (part.image && ((event.key === 'Backspace' && start === next) || (event.key === 'Delete' && start === offset))) {
                    event.preventDefault(); this.setSelectionRange(offset, next); this.insertText(''); return;
                }
                offset = next;
            }
        },
        paste(event) {
            if (event.defaultPrevented) return;
            if ([...event.clipboardData?.items || []].some(item => item.kind === 'file')) return;
            event.preventDefault(); this.insertText((event.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n'));
        },
        copy(event, cut = false) {
            const { start, end } = this.selection();
            if (start === end) return;
            event.preventDefault(); event.clipboardData.setData('text/plain', this.currentText.slice(start, end));
            if (cut) this.insertText('');
        },
        drop(event) {
            if ([...event.dataTransfer?.types || []].includes('Files')) return;
            event.preventDefault(); this.insertText(event.dataTransfer?.getData('text/plain') || '');
        }
    }
};
</script>

<style scoped>
.chat-composer-editor { white-space: pre-wrap; overflow-wrap: anywhere; outline: none; cursor: text; user-select: text; }
.chat-composer-editor :deep(.composer-emoji) { display: inline-block; width: 1.45em; height: 1.45em; vertical-align: -.3em; object-fit: contain; user-select: all; }
</style>
