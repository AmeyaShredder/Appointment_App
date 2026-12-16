import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { LoadError, Loading, LoadMore } from '../components/ui';
import { fetchDoctors, fetchSpecializations } from '../lib/operations';
import { experience } from '../lib/text';
import { usePages } from '../lib/usePages';

export function DoctorsPage() {
  const [params, setParams] = useSearchParams();
  const specialization = params.get('specialization');
  const specializations = useQuery({
    queryKey: ['specializations'],
    queryFn: fetchSpecializations,
  });
  const doctors = usePages(['doctors', specialization], (after) =>
    fetchDoctors(specialization, after),
  );

  return (
    <>
      <title>Find a doctor</title>
      <div className="page-head">
        <div>
          <h1>Find a doctor</h1>
          <p className="muted">Choose a doctor to see their open times.</p>
        </div>
        <div className="field">
          <label htmlFor="specialization">Specialization</label>
          <select
            id="specialization"
            value={specialization ?? ''}
            onChange={(event) =>
              setParams(event.target.value ? { specialization: event.target.value } : {})
            }
          >
            <option value="">All specializations</option>
            {specializations.data?.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
      </div>

      {doctors.isPending && <Loading what="doctors" />}
      {doctors.error && <LoadError error={doctors.error} retry={doctors.refetch} />}
      {doctors.isSuccess && doctors.items.length === 0 && (
        <p className="empty">
          {specialization
            ? `No doctors are listed under ${specialization}. Try all specializations.`
            : 'No doctors are listed yet. Check back soon.'}
        </p>
      )}
      {doctors.items.length > 0 && (
        <ul className="doctor-list">
          {doctors.items.map((doctor) => (
            <li key={doctor.id}>
              <Link to={`/doctors/${doctor.id}`}>
                <span className="doctor-name">{doctor.name}</span>
                <span>{doctor.specialization}</span>
                <span className="muted">{experience(doctor.experienceYears)}</span>
                <span className="doctor-cta">See open times</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={doctors} label="Show more doctors" />
    </>
  );
}
