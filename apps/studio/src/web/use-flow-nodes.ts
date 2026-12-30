import { useNodesState } from "@xyflow/react";
import { useCallback, useEffect } from "react";
import type { FlowNode } from "./flow-node.tsx";

/** ドラッグの途中は位置を手元で動かし、定義が変わったら定義の並びに戻す */
export function useFlowNodes(model: FlowNode[]) {
  const [nodes, setNodes, onNodesChange] = useNodesState(model);
  const resetNodes = useCallback(
    function resetNodes() {
      setNodes(model);
    },
    [model, setNodes],
  );
  useEffect(resetNodes, [resetNodes]);
  return { nodes, onNodesChange, resetNodes };
}
