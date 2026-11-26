import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useFileDropZone } from "./use-file-drop-zone";

function dragEvent(files: File[] = []) {
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    dataTransfer: { files, items: files.map(() => ({ kind: "file" })) },
  } as unknown as React.DragEvent;
}

describe("useFileDropZone", () => {
  it("ativa isDragging no enter e desativa no drop, emitindo os arquivos", () => {
    const onFiles = vi.fn();
    const { result } = renderHook(() => useFileDropZone(onFiles));
    expect(result.current.isDragging).toBe(false);

    act(() => result.current.dropHandlers.onDragEnter(dragEvent([new File(["x"], "a.pdf")])));
    expect(result.current.isDragging).toBe(true);

    const file = new File(["x"], "b.pdf");
    act(() => result.current.dropHandlers.onDrop(dragEvent([file])));
    expect(result.current.isDragging).toBe(false);
    expect(onFiles).toHaveBeenCalledWith([file]);
  });
});
