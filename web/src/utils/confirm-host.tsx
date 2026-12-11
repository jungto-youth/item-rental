import { Show } from "solid-js";
import { Modal } from "../components/ui/modal";
import { Button } from "../components/ui/button";
import { confirmRequest, resolveConfirm } from "./confirm";

export function ConfirmHost() {
  const request = confirmRequest();
  return (
    <Show when={request()}>
      {(req) => (
        <Modal
          open
          title={req().title ?? "확인"}
          maxWidth="400px"
          onClose={() => resolveConfirm(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => resolveConfirm(false)}>
                {req().cancelLabel ?? "취소"}
              </Button>
              <Button
                variant={req().danger ? "danger-solid" : "primary"}
                onClick={() => resolveConfirm(true)}
              >
                {req().confirmLabel ?? "확인"}
              </Button>
            </>
          }
        >
          <p class="m-0 whitespace-pre-line">{req().description ?? req().message}</p>
        </Modal>
      )}
    </Show>
  );
}
