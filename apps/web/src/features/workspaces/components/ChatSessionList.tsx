import { useState } from 'react';
import { Plus, MoreHorizontal, Pencil, Trash2, MessageSquare } from 'lucide-react';
import { Button } from '@aira/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@aira/ui/components/dropdown-menu';
import type { ChatSession } from '../hooks/use-chat-sessions';

interface ChatSessionListProps {
  sessions: ChatSession[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

export function ChatSessionList({
  sessions,
  selectedId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: ChatSessionListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const handleStartRename = (session: ChatSession) => {
    setEditingId(session.id);
    setEditValue(session.name);
  };

  const handleConfirmRename = () => {
    if (editingId && editValue.trim()) {
      onRename(editingId, editValue.trim());
    }
    setEditingId(null);
  };

  const handleConfirmDelete = (id: string) => {
    onDelete(id);
    setDeleteConfirmId(null);
  };

  if (sessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-4 text-center">
        <MessageSquare className="w-10 h-10 text-muted-foreground mb-3" />
        <p className="text-sm text-muted-foreground">
          Inicie uma conversa para explorar o conteúdo deste espaço
        </p>
        <Button variant="outline" size="sm" className="mt-4" onClick={onCreate}>
          <Plus className="w-4 h-4 mr-1" />
          Nova conversa
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b">
        <Button variant="outline" size="sm" className="w-full" onClick={onCreate}>
          <Plus className="w-4 h-4 mr-1" />
          Nova conversa
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {sessions.map((session) => (
          <div
            key={session.id}
            className={`group flex items-center gap-2 px-3 py-2 rounded-md cursor-pointer text-sm transition-colors ${
              selectedId === session.id
                ? 'bg-accent text-accent-foreground'
                : 'hover:bg-muted'
            }`}
            // A linha NÃO é focável: ela contém controles (input de rename,
            // DropdownMenu) e um widget `button` não pode aninhá-los — seria ARIA
            // inválido, além de violar o S6845 (tabIndex em elemento não-interativo).
            // Quem recebe foco e teclado é o <button> do nome, logo abaixo.
          >
            {editingId === session.id ? (
              <input
                className="flex-1 bg-background border rounded px-2 py-0.5 text-sm"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onBlur={handleConfirmRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmRename();
                  if (e.key === 'Escape') setEditingId(null);
                }}
                autoFocus
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <>
                <button
                  type="button"
                  // As margens negativas fazem o botão cobrir o padding da linha:
                  // o alvo de clique continua sendo a linha inteira, como antes.
                  className="flex-1 truncate text-left appearance-none bg-transparent border-0 cursor-pointer -my-2 -ml-3 py-2 pl-3"
                  onClick={() => onSelect(session.id)}
                >
                  {session.name}
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 opacity-0 group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => handleStartRename(session)}>
                      <Pencil className="w-4 h-4 mr-2" />
                      Renomear
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() => setDeleteConfirmId(session.id)}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      Excluir
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        ))}
      </div>

      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-background border rounded-lg p-6 max-w-sm mx-4">
            <h3 className="font-semibold mb-2">Excluir conversa</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Tem certeza que deseja excluir esta conversa? Todas as mensagens serão removidas permanentemente.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeleteConfirmId(null)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => handleConfirmDelete(deleteConfirmId)}
              >
                Excluir
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
