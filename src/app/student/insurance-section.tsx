import { Card } from "@/components/card";
import { getInsurance } from "@/server/insurance";

const LISTS = [
  { key: "covered", title: "Covered expenses" },
  { key: "notCovered", title: "Not covered" },
  { key: "discounts", title: "Discounts" },
] as const;

const EMPTY = "Official information has not been added yet.";

/** Shows only what was loaded from official data. */
export async function InsuranceSection() {
  const data = await getInsurance();
  return (
    <section style={{ marginTop: 28 }} aria-labelledby="insurance">
      <h2 id="insurance" style={{ marginBottom: 14 }}>Insurance</h2>
      <div className="trio">
        {LISTS.map(({ key, title }) => (
          <Card key={key}>
            <h3 style={{ margin: "0 0 8px" }}>{title}</h3>
            {data[key].length === 0 ? (
              <p className="soft">{EMPTY}</p>
            ) : (
              data[key].map(({ id, title, details }) => (
                <div className="sum wrapped" key={id} style={{ display: "block" }}>
                  <b>{title}</b>
                  {details && <p className="soft">{details}</p>}
                </div>
              ))
            )}
          </Card>
        ))}
      </div>
      <Card className="hospitals">
        <h3 style={{ marginBottom: 8 }}>Hospitals under the service</h3>
        {data.hospitals.length === 0 ? (
          <p className="soft">{EMPTY}</p>
        ) : (
          data.hospitals.map(({ id, name, address, phones, email }) => (
            <div className="sum wrapped" key={id} style={{ display: "block" }}>
              <b>{name}</b>
              <p className="soft">{address}</p>
              <p>
                {phones.map((phone) => (
                  <a key={phone} className="contact" href={`tel:${phone.replace(/[^+0-9]/g, "")}`}>{phone}</a>
                ))}
                {email && <a className="contact" href={`mailto:${email}`}>{email}</a>}
              </p>
            </div>
          ))
        )}
      </Card>
    </section>
  );
}