import { useMutation } from '@tanstack/react-query';
import { useState, type ChangeEvent, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { Field, Notice } from '../components/ui';
import { ApiError } from '../lib/api';
import { signup, type Role } from '../lib/operations';
import { useSignIn } from '../lib/useSignIn';

const EMPTY = {
  name: '',
  email: '',
  phone: '',
  password: '',
  specialization: '',
  experienceYears: '',
};

export function SignupPage() {
  const signIn = useSignIn();
  const [role, setRole] = useState<Role>('USER');
  const [form, setForm] = useState(EMPTY);
  const mutation = useMutation({ mutationFn: signup, onSuccess: signIn.complete });

  const fields = mutation.error instanceof ApiError ? mutation.error.fields : {};
  const bind = (name: keyof typeof EMPTY, errorKey: string = name) => ({
    name,
    value: form[name],
    error: fields[errorKey],
    required: true,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      setForm((previous) => ({ ...previous, [name]: value }));
    },
  });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    mutation.mutate({
      name: form.name,
      email: form.email,
      // People type phone numbers with spaces and dashes; the API wants digits.
      phone: form.phone.replace(/[\s()-]/g, ''),
      password: form.password,
      role,
      ...(role === 'DOCTOR'
        ? {
            doctorProfile: {
              specialization: form.specialization,
              experienceYears: Number(form.experienceYears),
            },
          }
        : {}),
    });
  };

  return (
    <div className="narrow">
      <title>Create an account</title>
      <h1>Create an account</h1>
      {mutation.error && (
        <Notice tone="error">
          {Object.keys(fields).length > 0
            ? 'Check the highlighted fields and try again.'
            : mutation.error.message}
        </Notice>
      )}
      <form onSubmit={submit}>
        <fieldset className="choice">
          <legend>I am a</legend>
          {(['USER', 'DOCTOR'] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="role"
                checked={role === value}
                onChange={() => setRole(value)}
              />
              {value === 'USER' ? 'Patient' : 'Doctor'}
            </label>
          ))}
        </fieldset>
        <Field label="Full name" autoComplete="name" maxLength={100} {...bind('name')} />
        <Field label="Email" type="email" autoComplete="email" {...bind('email')} />
        <Field
          label="Phone"
          type="tel"
          autoComplete="tel"
          hint="With country code, for example +91 98765 43210"
          {...bind('phone')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          hint="At least 8 characters"
          {...bind('password')}
        />
        {role === 'DOCTOR' && (
          <>
            <Field
              label="Specialization"
              hint="For example Cardiology"
              minLength={2}
              maxLength={100}
              {...bind('specialization', 'doctorProfile.specialization')}
            />
            <Field
              label="Years of experience"
              type="number"
              min={0}
              max={80}
              step={1}
              {...bind('experienceYears', 'doctorProfile.experienceYears')}
            />
          </>
        )}
        <button className="button" disabled={mutation.isPending}>
          {mutation.isPending ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p>
        Already have an account? <Link to={`/login${signIn.search}`}>Log in</Link>
      </p>
    </div>
  );
}
