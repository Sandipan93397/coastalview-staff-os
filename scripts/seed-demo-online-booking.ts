async function seedDemoBooking() {
  const res = await fetch("http://127.0.0.1:4000/api/v1/online-bookings/intake", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      externalReference: "WEB-DEMO-2026",
      roomTypeId: "rt_deluxe",
      checkInDate: "2026-12-15",
      checkOutDate: "2026-12-18",
      guestName: "Priya Sharma",
      guestPhone: "9876543210",
      guestEmail: "priya.sharma@example.com",
      adults: 2,
      children: 1,
      specialRequests: "High floor, quiet room with sea breeze",
      advancePaidPaise: 300000,
      paymentStatus: "paid"
    })
  });
  const data = await res.json();
  console.log("Demo booking intake created:", data);
}
seedDemoBooking().catch(console.error);
