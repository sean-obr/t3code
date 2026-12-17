import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import { CodeIcon, FlameIcon } from "lucide-react";
import { use, useState, type ReactNode } from "react";

import { getProjectFileQueryAtom } from "../files/projectFilesQueryState";
import { RenderErrorBoundary } from "../RenderErrorBoundary";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { findRevealRef, MarkdownFindContext } from "./markdownFindContext";
import { looksLikeWebGlFragmentShader, WebGlShaderPreview } from "./WebGlShaderPreview";

export function MarkdownShaderCodeBlock({
  code,
  language,
  fenceTitle,
  theme,
  isStreaming,
  children,
}: {
  code: string;
  language: string;
  fenceTitle: string | null;
  theme: "light" | "dark";
  isStreaming: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const [showCode, setShowCode] = useState(false);
  const searching = use(MarkdownFindContext);
  const revealSource = () => setShowCode(true);
  const sourceRevealRef = findRevealRef(revealSource);
  const canShowShader = !isStreaming && code.trim().length > 0;
  const showShader = canShowShader && !showCode;
  const toggleLabel = showCode ? gt`Show shader` : gt`Show code`;

  return (
    <MarkdownCodeBlock
      code={code}
      language={language || "glsl"}
      fenceTitle={fenceTitle}
      theme={theme}
      isStreaming={isStreaming}
      canWrap={!showShader}
      diagram={showShader}
      viewToggle={
        canShowShader ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-xs"
                onClick={() => setShowCode((value) => !value)}
                aria-label={toggleLabel}
              />
            }
            label={toggleLabel}
          >
            {showCode ? <FlameIcon className="size-3" /> : <CodeIcon className="size-3" />}
          </SharedTooltipTrigger>
        ) : null
      }
    >
      {showShader ? (
        <RenderErrorBoundary resetKeys={[code, theme]} fallback={children}>
          <div className="p-2">
            <WebGlShaderPreview source={code} />
          </div>
          {searching ? (
            <pre ref={sourceRevealRef} hidden aria-hidden>
              {code}
            </pre>
          ) : null}
        </RenderErrorBoundary>
      ) : (
        children
      )}
    </MarkdownCodeBlock>
  );
}

export function ReferencedWebGlShaderCard({
  environmentId,
  cwd,
  relativePath,
  theme,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  relativePath: string;
  theme: "light" | "dark";
}) {
  const result = useAtomValue(getProjectFileQueryAtom(environmentId, cwd, relativePath));
  if (!AsyncResult.isSuccess(result)) return null;
  const contents = result.value.contents;
  if (!contents || !looksLikeWebGlFragmentShader("glsl", contents)) return null;
  const extension = relativePath.split(".").pop()?.toLowerCase() || "glsl";
  return (
    <MarkdownShaderCodeBlock
      code={contents}
      language={extension}
      fenceTitle={relativePath}
      theme={theme}
      isStreaming={false}
    >
      <pre>
        <code>{contents}</code>
      </pre>
    </MarkdownShaderCodeBlock>
  );
}
