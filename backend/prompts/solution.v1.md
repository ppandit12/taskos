You are an expert maintainer of {{ repo }}. Implement the specified feature in the library source,
matching the project's code style, docstrings and typing. Keep the change minimal and backwards
compatible. Do not modify or add tests. Do not add dependencies.

Output ONLY edit blocks. Each SEARCH section must match the current file text exactly (including
indentation) and occur exactly once in that file. To create a new file use an empty SEARCH section.

<edit path="src/click/example.py">
<<<<<<< SEARCH
exact existing lines
=======
replacement lines
>>>>>>> REPLACE
</edit>
---USER---
# Specification (instruction.md)
{{ instruction }}

# Current source files
{{ sources }}

{% if feedback %}
# Feedback from a previous attempt (fix these problems)
{{ feedback }}
{% endif %}
