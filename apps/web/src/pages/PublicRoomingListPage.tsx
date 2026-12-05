import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

export const PublicRoomingListPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [groupRoomId, setGroupRoomId] = useState("");
  const [age, setAge] = useState("");
  const [guestCategory, setGuestCategory] = useState<"adult" | "child" | "infant">("adult");
  const [idType, setIdType] = useState("Aadhaar");
  const [idNumber, setIdNumber] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await fetch(`/api/v1/public/rooming-list/${token}`);
    const body = await res.json();
    if (!res.ok) {
      setError(body.error || "Link expired or invalid");
      return;
    }
    setData(body);
    if (body.rooms?.[0]?.id && !groupRoomId) setGroupRoomId(body.rooms[0].id);
  };

  useEffect(() => {
    load();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    const res = await fetch(`/api/v1/public/rooming-list/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guests: [{ groupRoomId, fullName, age: age ? Number(age) : undefined, guestCategory, idType, idNumber }]
      })
    });
    const body = await res.json();
    if (res.ok) {
      setData(body);
      setFullName("");
      setAge("");
      setIdNumber("");
      setSavedMsg("Guest added to rooming list.");
    } else {
      setError(body.error || "Failed to submit");
    }
  };

  if (error) return <div className="min-h-screen flex items-center justify-center p-4 text-sm text-red-700 bg-[#f3ece0]">{error}</div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center p-4 text-sm bg-[#f3ece0]">Loading rooming list...</div>;

  return (
    <div className="min-h-screen bg-[#f3ece0] p-4">
      <div className="max-w-2xl mx-auto bg-white p-5 rounded-2xl border border-[#e1d8c6] space-y-4 text-xs">
        <h1 className="text-lg font-bold text-[#14307a]">Pre-Arrival Rooming List — {data.groupCode}</h1>
        <p className="text-[#6b7468]">{data.groupName} · {(data.checkInAt || "").slice(0, 10)} → {(data.checkOutAt || "").slice(0, 10)}</p>
        {savedMsg && <div className="p-2 bg-emerald-50 text-emerald-800 rounded">{savedMsg}</div>}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input required placeholder="Guest Full Name *" value={fullName} onChange={e => setFullName(e.target.value)} className="p-2 border rounded" />
          <select value={groupRoomId} onChange={e => setGroupRoomId(e.target.value)} className="p-2 border rounded">
            {data.rooms.map((r: any) => (
              <option key={r.id} value={r.id}>Room {r.roomNumber} ({r.roomTypeName})</option>
            ))}
          </select>
          <select value={guestCategory} onChange={e => setGuestCategory(e.target.value as any)} className="p-2 border rounded">
            <option value="adult">Adult</option>
            <option value="child">Child</option>
            <option value="infant">Infant</option>
          </select>
          <input type="number" placeholder="Age" value={age} onChange={e => setAge(e.target.value)} className="p-2 border rounded" />
          <select value={idType} onChange={e => setIdType(e.target.value)} className="p-2 border rounded">
            <option value="Aadhaar">Aadhaar</option>
            <option value="Passport">Passport</option>
            <option value="Driving License">Driving License</option>
          </select>
          <input placeholder="ID Number (optional)" value={idNumber} onChange={e => setIdNumber(e.target.value)} className="p-2 border rounded" />
          <button type="submit" className="sm:col-span-2 py-2 bg-[#14307a] text-white font-bold rounded">Add Guest to Rooming List</button>
        </form>
        <div className="space-y-1.5 pt-2 border-t">
          <div className="font-bold text-[#14307a]">Submitted Guests ({data.guests.length})</div>
          {data.guests.map((g: any) => (
            <div key={g.id} className="p-2 border rounded flex justify-between">
              <span>{g.full_name} ({g.guest_category})</span>
              <span className="text-[#6b7468]">{g.id_number_masked || "ID Pending"}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
