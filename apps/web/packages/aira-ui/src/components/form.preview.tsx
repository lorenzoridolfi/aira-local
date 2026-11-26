import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useForm } from "react-hook-form";
import { Button } from "../components/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "../components/form";
import { Input } from "../components/input";
import type { CatalogPreview } from "../lib/catalog-meta";

function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copiar JSX: ${jsx}`}
      title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? (
        <Check aria-hidden="true" className="size-3 text-success" />
      ) : (
        <Copy aria-hidden="true" className="size-3" />
      )}
    </button>
  );
}

function Row({
  label,
  jsx,
  children,
  divider,
}: {
  label: string;
  jsx: string;
  children: ReactNode;
  divider?: boolean;
}) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-1 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-3 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

type Values = { username: string };

const preview: CatalogPreview = () => {
  const form = useForm<Values>({ defaultValues: { username: "" } });
  const onSubmit = form.handleSubmit(() => {
    // demo only — no submit handler
  });
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
      <Row
        label="default"
        jsx={`<Form {...form}><FormField name="username" render={({ field }) => <FormItem><FormLabel>label</FormLabel><FormControl><Input {...field} /></FormControl></FormItem>} /></Form>`}
      >
        <Form {...form}>
          <form onSubmit={onSubmit} className="flex flex-col gap-4 w-full max-w-sm">
            <FormField
              control={form.control}
              name="username"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>username</FormLabel>
                  <FormControl>
                    <Input placeholder="enter username" {...field} />
                  </FormControl>
                  <FormDescription>your display name.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-fit">
              submit
            </Button>
          </form>
        </Form>
      </Row>
    </div>
  );
};

export default preview;
