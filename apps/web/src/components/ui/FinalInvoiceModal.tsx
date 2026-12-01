import React from "react";
import { InvoiceDTO } from "@coastal-view/shared";
import { InvoicePreviewModal } from "./InvoicePreviewModal";

interface FinalInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: InvoiceDTO | null;
  isDuplicate?: boolean;
}

export const FinalInvoiceModal: React.FC<FinalInvoiceModalProps> = (props) => {
  return <InvoicePreviewModal {...props} />;
};
