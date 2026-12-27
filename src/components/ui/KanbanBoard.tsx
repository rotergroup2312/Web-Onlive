import { useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useSortable, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { cn } from '../../lib/utils/cn';

export interface KanbanColumnDef {
  id: string;
  title: string;
  accentColor?: string;
  subtitle?: string;
}

export interface KanbanCardItem {
  id: string;
  columnId: string;
}

export interface KanbanBoardProps<T extends KanbanCardItem> {
  columns: KanbanColumnDef[];
  items: T[];
  onMoveItem: (itemId: string, toColumnId: string) => void;
  renderCard: (item: T, isDragging?: boolean) => ReactNode;
  renderColumnFooter?: (column: KanbanColumnDef) => ReactNode;
}

function DroppableColumn<T extends KanbanCardItem>({
  column,
  items,
  renderCard,
  renderColumnFooter,
}: {
  column: KanbanColumnDef;
  items: T[];
  renderCard: (item: T, isDragging?: boolean) => ReactNode;
  renderColumnFooter?: (column: KanbanColumnDef) => ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column:${column.id}`,
    data: { type: 'column', columnId: column.id },
  });

  return (
    <div
      ref={setNodeRef}
      data-testid={`kanban-column-${column.id}`}
      className={cn(
        'glass-surface rounded-3xl p-4 flex flex-col gap-3 min-w-[290px] w-[300px] lg:w-auto lg:min-w-[270px] lg:flex-1 shrink-0 transition-colors',
        isOver && 'border-[#FF4E00] bg-[#FF4E00]/5'
      )}
    >
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--wo-glass-border)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: column.accentColor ?? '#FF4E00' }}
            />
            <h3 className="text-sm font-bold text-[var(--wo-text-primary)] truncate">
              {column.title}
            </h3>
          </div>
          {column.subtitle && (
            <p className="text-xs text-[var(--wo-text-muted)] mt-1 tabular-nums">
              {column.subtitle}
            </p>
          )}
        </div>
        <span className="text-xs font-bold text-[var(--wo-text-secondary)] px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/8 tabular-nums">
          {items.length}
        </span>
      </div>

      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-3 min-h-[120px] flex-1">
          {items.map((item) => (
            <SortableCard key={item.id} item={item} renderCard={renderCard} />
          ))}
        </div>
      </SortableContext>

      {renderColumnFooter?.(column)}
    </div>
  );
}

function SortableCard<T extends KanbanCardItem>({
  item,
  renderCard,
}: {
  item: T;
  renderCard: (item: T, isDragging?: boolean) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({
      id: item.id,
      data: { type: 'card', columnId: item.columnId },
    });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn(
        'touch-none cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-40'
      )}
    >
      {renderCard(item, isDragging)}
    </div>
  );
}

export function KanbanBoard<T extends KanbanCardItem>({
  columns,
  items,
  onMoveItem,
  renderCard,
  renderColumnFooter,
}: KanbanBoardProps<T>) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const activeItem = activeId ? items.find((i) => i.id === activeId) ?? null : null;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;

    const itemId = String(active.id);
    const overId = String(over.id);

    let targetColumnId: string | undefined;
    if (overId.startsWith('column:')) {
      targetColumnId = overId.replace('column:', '');
    } else {
      const overItem = items.find((i) => i.id === overId);
      targetColumnId = overItem?.columnId;
    }

    const draggedItem = items.find((i) => i.id === itemId);
    if (draggedItem && targetColumnId && draggedItem.columnId !== targetColumnId) {
      onMoveItem(itemId, targetColumnId);
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
        {columns.map((col) => (
          <DroppableColumn
            key={col.id}
            column={col}
            items={items.filter((i) => i.columnId === col.id)}
            renderCard={renderCard}
            renderColumnFooter={renderColumnFooter}
          />
        ))}
      </div>
      <DragOverlay>
        {activeItem ? (
          <div className="rotate-[1.5deg] opacity-95">{renderCard(activeItem, true)}</div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
