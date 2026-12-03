/*
 * Состав левого рельса: что можно положить на холст.
 *
 * Рейку инструментов мы однажды уже отвергли — и по делу: у Whimsical объект
 * создают мышью, выбрал инструмент и ткнул, а у нас узел это строка файла,
 * и рождается он от структуры. Но из этого следовал только отказ от режимов
 * и от «поставить фигуру куда попало», а не от самого места. Добавить в
 * документ можно ровно две вещи — новый блок и новый элемент внутри блока, —
 * и обе до сих пор жили врозь: типы блоков в выпадающем меню верхней панели,
 * элементы вообще нигде, кроме клавиш Tab и Enter.
 *
 * Рельс собирает их вместе и отвечает на один вопрос: «что я сейчас могу
 * добавить». Верхняя группа не меняется никогда — блок любого типа можно
 * создать всегда, и кнопка типа обязана стоять на одном месте. Нижняя
 * зависит от выделенного: ребёнок бывает только у карты, карточка только
 * у доски. Чего нельзя — того нет: серая кнопка занимает то же место
 * и требует объяснения, почему она серая.
 *
 * Как и у панели выделения, здесь только правило. Рисует и выполняет app.ts.
 */

export interface RailSel {
	kind: 'mindmap' | 'flow' | 'board' | 'gantt' | 'sequence' | 'table' | 'code' | 'sticky'
	/** Разновидность доски; у дорожек стоит и при kind: 'flow'. */
	board?: 'kanban' | 'swimlane' | 'journey' | 'story'
	/** У выделенного узла есть родитель: значит, есть и сосед, и место над ним. */
	hasParent: boolean
}

/** Типы блоков в порядке рельса; хвост идентификатора команды `new:*`. */
export const BLOCKS = ['map', 'flow', 'lanes', 'kanban', 'sequence', 'gantt', 'journey', 'table', 'code'] as const

/** Род элемента, который добавляется внутрь блока. */
export type AddKind = 'child' | 'step' | 'card' | 'task' | 'actor' | 'row' | 'none'

/**
 * Что добавляется в этот блок: от этого зависит и кнопка рельса, и то,
 * что сделает Tab. Решение одно, потому что вопрос один.
 */
export function addKind(s: Pick<RailSel, 'kind' | 'board'>): AddKind {
	// Дорожки — это flowchart с subgraph, но ведут себя как доска: следующий
	// элемент там карточка в той же полосе, а не следующий шаг потока.
	// В блоке кода добавлять нечего: он весь один узел.
	if (s.kind === 'code') return 'none'
	if (s.kind === 'table') return 'row'
	if (s.board === 'swimlane' || s.kind === 'board') return 'card'
	if (s.kind === 'gantt') return 'task'
	if (s.kind === 'sequence') return 'actor'
	if (s.kind === 'flow') return 'step'
	return 'child'
}

/**
 * Предел кнопок рельса. Он вертикальный, и упирается не в ширину окна,
 * а в высоту экрана ноутбука: тринадцатая кнопка означает, что группу пора
 * сворачивать, а не что рельс пора удлинять.
 */
export const LIMIT = 12

export function railSlots(sel: RailSel | null): string[] {
	const out: string[] = BLOCKS.map((b) => `new:${b}`)
	if (!sel) return out

	const k = addKind(sel)
	if (k === 'none') return out
	out.push('|')
	if (k === 'child') {
		out.push('add-child')
		// У корня соседа нет: он один на весь блок, и уровня над ним тоже нет.
		if (sel.hasParent) out.push('add-sibling', 'add-parent')
	} else if (k === 'step') out.push('flow-next', 'flow-branch')
	else if (k === 'card') out.push('board-card')
	else if (k === 'task') out.push('gantt-task')
	else if (k === 'row') out.push('table-row')
	else out.push('seq-actor')
	return out
}
