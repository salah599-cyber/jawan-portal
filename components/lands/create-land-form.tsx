"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createLand, extractLandFromMulkiya } from "@/lib/actions/lands";
import type { LandRegisteredHolderInput } from "@/lib/actions/lands";
import { EDITABLE_ASSET_STATUS_ENTRIES, LAND_USE_LABELS } from "@/lib/labels";
import { getLandDocumentTypeLabels } from "@/lib/lands/location";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EntitySelect } from "@/components/platform/entity-select";
import { LandLocationFields, initialLandLocationValues } from "@/components/lands/land-location-fields";
import { LandRegisteredHoldersFields } from "@/components/lands/land-registered-holders-fields";
import { ALLOWED_UPLOAD_ACCEPT, validateUploadFile } from "@/lib/upload-limits";

const MULKIA_IMPORT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

function FileSection({
  id,
  name,
  label,
  description,
  inputRef,
}: {
  id: string;
  name: string;
  label: string;
  description: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        ref={inputRef}
        name={name}
        type="file"
        multiple
        accept={ALLOWED_UPLOAD_ACCEPT}
      />
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

export function CreateLandForm({ entities }: { entities: { id: string; name: string }[] }) {
  const router = useRouter();
  const mulkiaInputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [extracting, startExtractTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [locationValues, setLocationValues] = useState(initialLandLocationValues());
  const [status, setStatus] = useState("ACTIVE");
  const [entityId, setEntityId] = useState(entities[0]?.id ?? "");
  const [landUse, setLandUse] = useState("RESIDENTIAL");
  const [currency, setCurrency] = useState("OMR");
  const [name, setName] = useState("");
  const [plotNumber, setPlotNumber] = useState("");
  const [areaSqm, setAreaSqm] = useState("");
  const [coordinates, setCoordinates] = useState("");
  const [ownershipPct, setOwnershipPct] = useState("100");
  const [acquisitionDate, setAcquisitionDate] = useState("");
  const [notes, setNotes] = useState("");
  const [holders, setHolders] = useState<LandRegisteredHolderInput[]>([
    { name: "", ownershipPct: "", email: "", phone: "", notes: "" },
  ]);
  const [holdersFieldKey, setHoldersFieldKey] = useState(0);

  const isInternational = locationValues.locationType === "INTERNATIONAL";
  const docLabels = getLandDocumentTypeLabels(isInternational);

  function attachMulkiaFile(file: File) {
    const input = mulkiaInputRef.current;
    if (!input) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
  }

  function handleMulkiyaImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const validationError = validateUploadFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setImportNotice(null);

    const importData = new FormData();
    importData.set("mulkiyaFile", file);

    startExtractTransition(async () => {
      try {
        const extracted = await extractLandFromMulkiya(importData);
        setName(extracted.name);
        setLocationValues(extracted.locationValues);
        setPlotNumber(extracted.plotNumber);
        setLandUse(extracted.landUse);
        setAreaSqm(extracted.areaSqm);
        setCoordinates(extracted.coordinates);
        setOwnershipPct(extracted.ownershipPct);
        setAcquisitionDate(extracted.acquisitionDate);
        setNotes(extracted.notes);
        setHolders(extracted.holders);
        setHoldersFieldKey((key) => key + 1);
        attachMulkiaFile(file);
        setImportNotice(
          "Fields were filled from the mulkiya. Review every value, choose the entity, then click Register Land.",
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to read mulkiya.");
      }
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);
    formData.set("status", status);
    formData.set("entityId", entityId);
    formData.set("landUse", landUse);
    formData.set("currency", currency);
    formData.set("name", name);
    formData.set("plotNumber", plotNumber);
    formData.set("areaSqm", areaSqm);
    formData.set("coordinates", coordinates);
    formData.set("ownershipPct", ownershipPct);
    formData.set("acquisitionDate", acquisitionDate);
    formData.set("notes", notes);

    startTransition(async () => {
      try {
        const land = await createLand(formData);
        router.push("/lands/" + land.id);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to register land.");
      }
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>Register Land</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-dashed p-4 md:col-span-2">
            <Label htmlFor="mulkiyaImport">Import from Mulkiya</Label>
            <Input
              id="mulkiyaImport"
              type="file"
              accept={MULKIA_IMPORT_ACCEPT}
              disabled={extracting || pending}
              onChange={handleMulkiyaImport}
            />
            <p className="text-xs text-muted-foreground">
              Upload a scanned Arabic title deed (PDF or image). Fields are auto-filled for review before registration.
            </p>
            {extracting ? (
              <p className="text-xs text-muted-foreground">Reading mulkiya with Gemini…</p>
            ) : null}
            {importNotice ? <p className="text-xs text-muted-foreground">{importNotice}</p> : null}
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="name">Land Name</Label>
            <Input
              id="name"
              name="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Seeb Plot 1234 or Dubai Marina Plot"
            />
          </div>

          <LandLocationFields values={locationValues} onChange={setLocationValues} />

          <div className="space-y-2">
            <Label htmlFor="plotNumber">Plot Number</Label>
            <Input
              id="plotNumber"
              name="plotNumber"
              value={plotNumber}
              onChange={(e) => setPlotNumber(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Land Use</Label>
            <Select value={landUse} onValueChange={setLandUse}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(LAND_USE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="areaSqm">Area (m²)</Label>
            <Input
              id="areaSqm"
              name="areaSqm"
              type="number"
              step="0.01"
              min="0"
              value={areaSqm}
              onChange={(e) => setAreaSqm(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="coordinates">GPS Coordinates</Label>
            <Input
              id="coordinates"
              name="coordinates"
              value={coordinates}
              onChange={(e) => setCoordinates(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Entity</Label>
            <EntitySelect entities={entities} value={entityId} onValueChange={setEntityId} />
          </div>
          <LandRegisteredHoldersFields key={holdersFieldKey} initialHolders={holders} />
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {EDITABLE_ASSET_STATUS_ENTRIES.map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Currency</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {["OMR", "USD", "EUR", "GBP", "AED"].map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ownershipPct">Ownership %</Label>
            <Input
              id="ownershipPct"
              name="ownershipPct"
              type="number"
              step="0.01"
              min="0"
              max="100"
              value={ownershipPct}
              onChange={(e) => setOwnershipPct(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="acquisitionDate">Acquisition Date</Label>
            <Input
              id="acquisitionDate"
              name="acquisitionDate"
              type="date"
              value={acquisitionDate}
              onChange={(e) => setAcquisitionDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="acquisitionCost">Acquisition Cost</Label>
            <Input id="acquisitionCost" name="acquisitionCost" type="number" step="0.01" min="0" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="currentValue">Current Value</Label>
            <Input id="currentValue" name="currentValue" type="number" step="0.01" min="0" />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              name="notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <div className="md:col-span-2"><p className="mb-3 text-sm font-medium">Documents (optional — upload now or later)</p></div>
          <FileSection
            id="krookiFiles"
            name="krookiFiles"
            label={docLabels.KROOKI}
            description={isInternational ? "Survey maps and plot plans." : "Survey maps and Krooki certificates."}
          />
          <FileSection
            id="mulkiaFiles"
            name="mulkiaFiles"
            label={docLabels.MULKIA}
            description={isInternational ? "Title deed or registration documents." : "Title deed (Mulkia)."}
            inputRef={mulkiaInputRef}
          />
          <FileSection id="otherFiles" name="otherFiles" label={docLabels.OTHER} description="Supporting documents. Multiple files allowed." />
          {error ? <p className="text-sm text-destructive md:col-span-2">{error}</p> : null}
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" disabled={pending || extracting}>
              {pending ? "Registering..." : "Register Land"}
            </Button>
            <Button type="button" variant="outline" onClick={() => router.back()}>Cancel</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
