export type Database = {
  public: {
    Tables: {
      books: {
        Row: {
          id: string;
          isbn: string;
          title: string;
          author: string;
          cover_url: string | null;
          description: string | null;
          created_at: string;
          created_by: string;
        };
        Insert: {
          id?: string;
          isbn: string;
          title: string;
          author: string;
          cover_url?: string | null;
          description?: string | null;
          created_at?: string;
          created_by: string;
        };
        Update: {
          id?: string;
          isbn?: string;
          title?: string;
          author?: string;
          cover_url?: string | null;
          description?: string | null;
          created_at?: string;
          created_by?: string;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          id: string;
          book_id: string;
          author_id: string;
          author_name: string;
          title: string;
          body: string;
          rating: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          author_id: string;
          author_name: string;
          title: string;
          body: string;
          rating: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          author_id?: string;
          author_name?: string;
          title?: string;
          body?: string;
          rating?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'reviews_book_id_fkey';
            columns: ['book_id'];
            isOneToOne: false;
            referencedRelation: 'books';
            referencedColumns: ['id'];
          },
        ];
      };
      comments: {
        Row: {
          id: string;
          review_id: string;
          author_id: string;
          author_name: string;
          body: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          review_id: string;
          author_id: string;
          author_name: string;
          body: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          review_id?: string;
          author_id?: string;
          author_name?: string;
          body?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'comments_review_id_fkey';
            columns: ['review_id'];
            isOneToOne: false;
            referencedRelation: 'reviews';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_book_review: {
        Args: {
          p_isbn: string;
          p_title: string;
          p_author: string;
          p_cover_url: string | null;
          p_description: string | null;
          p_review_title: string;
          p_review_body: string;
          p_review_rating: number;
        };
        Returns: string;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
