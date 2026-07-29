#!/usr/bin/env perl
use strict;
use warnings;

local $/;
my $sql = <STDIN> // '';

sub sql_string {
  my ($value) = @_;
  $value =~ s/'/''/g;
  return "'$value'";
}

sub ident_name {
  my ($value) = @_;
  $value =~ s/^\s+|\s+$//g;
  if ($value =~ /^"(.*)"$/s) {
    $value = $1;
    $value =~ s/""/"/g;
  }
  return $value;
}

$sql =~ s/\bCREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS\b)/CREATE TABLE IF NOT EXISTS /gi;
$sql =~ s{\bCREATE\s+(UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS\b)}{'CREATE ' . (defined $1 ? $1 : '') . 'INDEX IF NOT EXISTS '}gie;
$sql =~ s/\bADD\s+COLUMN\s+(?!IF\s+NOT\s+EXISTS\b)/ADD COLUMN IF NOT EXISTS /gi;

$sql =~ s{
  \bCREATE\s+POLICY\s+
  (?:"((?:[^"]|"")*)"|([A-Za-z_][A-Za-z0-9_\$]*))
  \s+ON\s+
  ((?:"(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_\$]*)(?:\s*\.\s*(?:"(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_\$]*))?)
  \s+
  (.*?);
}{
  my $quoted_policy = defined $1;
  my $policy_name = $quoted_policy ? $1 : $2;
  $policy_name =~ s/""/"/g;

  my $table_expr = $3;
  my $policy_body = $4;
  my @table_parts = split /\s*\.\s*/, $table_expr;
  my $table_name = ident_name($table_parts[-1]);
  my $schema_name = @table_parts > 1 ? ident_name($table_parts[-2]) : '';
  my $schema_predicate = $schema_name ne ''
    ? '      AND schemaname = ' . sql_string($schema_name) . "\n"
    : "      AND schemaname = current_schema()\n";
  my $policy_ident = $quoted_policy ? "\"$1\"" : $2;
  my $statement = "CREATE POLICY $policy_ident ON $table_expr $policy_body;";

  "DO \$\$\n"
    . "BEGIN\n"
    . "  IF NOT EXISTS (\n"
    . "    SELECT 1\n"
    . "    FROM pg_policies\n"
    . "    WHERE policyname = " . sql_string($policy_name) . "\n"
    . $schema_predicate
    . "      AND tablename = " . sql_string($table_name) . "\n"
    . "  ) THEN\n"
    . "    $statement\n"
    . "  END IF;\n"
    . "END \$\$;";
}gexis;

print $sql;
